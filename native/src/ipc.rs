use crate::state::Session;
use serde_json::json;
use std::{
    io::{self, BufRead, BufReader, Write},
    sync::mpsc::{self, Receiver, Sender},
    time::Duration,
};

const UNAVAILABLE: &str = "SESSION_UNAVAILABLE";
const MISMATCH: &str = "SESSION_IDENTITY_MISMATCH";
const MAX_REQUEST: usize = 262144;

#[cfg(windows)]
fn open(id: &str, pid: u32) -> Result<std::fs::File, &'static str> {
    use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
    use windows_sys::Win32::System::Pipes::GetNamedPipeServerProcessId;
    // Local names only. SECURITY_IDENTIFICATION prevents server impersonation.
    let pipe = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .security_qos_flags(0x10000)
        .open(format!(r"\\.\pipe\browser-kit-{id}"))
        .map_err(|_| UNAVAILABLE)?;
    let mut server = 0;
    if unsafe { GetNamedPipeServerProcessId(pipe.as_raw_handle(), &mut server) } == 0
        || server != pid
    {
        return Err(MISMATCH);
    }
    Ok(pipe)
}

#[cfg(unix)]
fn open(id: &str, _pid: u32) -> Result<std::os::unix::net::UnixStream, &'static str> {
    use std::os::unix::{fs::MetadataExt, net::UnixStream};
    let dir = format!("/tmp/browser-kit-{id}");
    let stat = std::fs::symlink_metadata(&dir).map_err(|_| UNAVAILABLE)?;
    if !stat.is_dir() || stat.uid() != unsafe { libc::geteuid() } || stat.mode() & 0o077 != 0 {
        return Err(MISMATCH);
    }
    UnixStream::connect(format!("{dir}/cli.sock")).map_err(|_| UNAVAILABLE)
}

fn line(reader: impl BufRead, max: u64) -> io::Result<String> {
    let mut s = String::new();
    reader.take(max).read_line(&mut s)?;
    if s.pop() != Some('\n') {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok(s)
}

// Keep blocking OS reads off the caller so both transports have bounded waits.
// A timeout ends the client. No reconnect or retry after a possible write.
pub struct Pipe {
    requests: Sender<Vec<u8>>,
    responses: Receiver<Result<String, &'static str>>,
}

impl Pipe {
    pub fn connect(s: &Session) -> Result<Self, &'static str> {
        let id = s.ipc.clone().ok_or("IPC_UNAVAILABLE")?;
        if id.len() != 36 || !id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
            return Err(MISMATCH);
        }
        let pid = s.pid;
        let (requests, rx) = mpsc::channel::<Vec<u8>>();
        let (tx, responses) = mpsc::channel();
        std::thread::Builder::new()
            .spawn(move || {
                let mut stream = match open(&id, pid) {
                    Ok(file) => BufReader::new(file),
                    Err(e) => {
                        let _ = tx.send(Err(e));
                        return;
                    }
                };
                if tx
                    .send(line(&mut stream, 1024).map_err(|_| UNAVAILABLE))
                    .is_err()
                {
                    return;
                }
                while let Ok(data) = rx.recv() {
                    if stream.get_mut().write_all(&data).is_err() {
                        break;
                    }
                    let reply = line(&mut stream, u64::MAX).map_err(|_| UNAVAILABLE);
                    if tx.send(reply).is_err() {
                        break;
                    }
                }
            })
            .map_err(|_| UNAVAILABLE)?;
        if responses
            .recv_timeout(Duration::from_secs(2))
            .map_err(|_| UNAVAILABLE)??
            != s.instance
        {
            return Err(MISMATCH);
        }
        let auth = json!({"instance":s.instance,"token":s.token});
        requests
            .send(format!("{auth}\n").into_bytes())
            .map_err(|_| UNAVAILABLE)?;
        if responses
            .recv_timeout(Duration::from_secs(2))
            .map_err(|_| UNAVAILABLE)??
            != "OK"
        {
            return Err(MISMATCH);
        }
        Ok(Self {
            requests,
            responses,
        })
    }

    pub fn send(&self, s: &Session, argv: &[String], waited: bool) -> Result<String, &'static str> {
        let mut data = json!({"instance":s.instance,"argv":argv,"waitedForHandoff":waited})
            .to_string()
            .into_bytes();
        if data.len() > MAX_REQUEST {
            return Ok(r#"{"ok":false,"error":"REQUEST_TOO_LARGE","executed":false}"#.into());
        }
        data.push(b'\n');
        self.requests.send(data).map_err(|_| UNAVAILABLE)?;
        self.responses
            .recv_timeout(Duration::from_secs(60))
            .map_err(|_| UNAVAILABLE)?
    }
}
