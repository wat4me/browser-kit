mod ipc;
mod state;
use serde_json::{json, Value};
use state::Session;
use std::io::{self, BufRead, Write};
use std::{
    env,
    path::Path,
    process::{Command, ExitCode},
    thread,
    time::{Duration, Instant},
};
use ureq::Agent as Client;

struct Invocation {
    name: String,
    argv: Vec<String>,
    quiet: bool,
    wait: bool,
}
fn parse(args: &[String]) -> Option<Invocation> {
    // Only accelerate the canonical form. Let cli.js handle all other spellings.
    let name = args.first()?.strip_prefix("-s=")?.to_owned();
    command(name, args.get(1..)?)
}
fn command(name: String, argv: &[String]) -> Option<Invocation> {
    let cmd = argv.first()?.as_str();
    if cmd.starts_with('-') || matches!(cmd, "open" | "close" | "show" | "help" | "trace" | "mcp") {
        return None;
    }
    let options = &argv[..argv.iter().position(|a| a == "--").unwrap_or(argv.len())];
    if options
        .iter()
        .any(|a| a == "--help" || a.starts_with("-s=") || a.starts_with("--run="))
    {
        return None;
    }
    Some(Invocation {
        name,
        argv: argv.to_vec(),
        quiet: options.iter().any(|a| a == "--quiet"),
        wait: !options.iter().any(|a| a == "--no-wait"),
    })
}

fn verify(client: &Client, s: &Session) -> Result<(), &'static str> {
    let mut res = client
        .get(format!("{}/identity", s.base))
        .config()
        .timeout_global(Some(Duration::from_secs(2)))
        .build()
        .call()
        .map_err(|_| "SESSION_UNAVAILABLE")?;
    if !res.status().is_success()
        || res
            .body_mut()
            .with_config()
            .limit(1024)
            .read_to_vec()
            .map_err(|_| "SESSION_UNAVAILABLE")?
            != s.instance.as_bytes()
    {
        return Err("SESSION_IDENTITY_MISMATCH");
    }
    Ok(())
}

// Once a command may have reached the daemon, never retry on transport errors.
fn post(client: &Client, s: &Session, body: &Value) -> Result<String, &'static str> {
    let res = client
        .post(format!("{}/api", s.base))
        .header("authorization", format!("Bearer {}", s.token))
        .header("content-type", "application/json")
        .send(body.to_string())
        .map_err(|_| "SESSION_UNAVAILABLE")?;
    if !res.status().is_success() {
        return Err("SESSION_UNAVAILABLE");
    }
    let mut raw = String::new();
    std::io::Read::read_to_string(&mut res.into_body().into_reader(), &mut raw)
        .map_err(|_| "SESSION_UNAVAILABLE")?;
    Ok(raw)
}

fn decode(raw: String) -> Result<(String, Value), &'static str> {
    let data: Value = serde_json::from_str(&raw).map_err(|_| "SESSION_UNAVAILABLE")?;
    if !data["ok"].is_boolean() {
        return Err("SESSION_UNAVAILABLE");
    }
    Ok((raw, data))
}

enum Transport {
    Http(Client),
    Ipc(ipc::Pipe),
}
impl Transport {
    fn connect(s: &Session, persistent: bool) -> Result<Self, &'static str> {
        if persistent || (s.ipc.is_some() && env::var_os("BROWSER_KIT_NATIVE_HTTP").is_none()) {
            return ipc::Pipe::connect(s).map(Self::Ipc);
        }
        let client = Client::config_builder()
            .proxy(None)
            .max_redirects(0)
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(60)))
            .build()
            .new_agent();
        verify(&client, s)?;
        Ok(Self::Http(client))
    }
    fn send(
        &self,
        s: &Session,
        argv: &[String],
        waited: bool,
        poll: bool,
    ) -> Result<(String, Value), &'static str> {
        let raw = match self {
            Self::Ipc(p) => p.send(s, argv, waited)?,
            Self::Http(client) => {
                if waited || poll {
                    verify(client, s)?
                }
                let body = if poll {
                    json!({"cmd":"status","limit":1})
                } else {
                    json!({"cmd":"native-cli","instance":s.instance,"argv":argv,"waitedForHandoff":waited})
                };
                post(client, s, &body)?
            }
        };
        decode(raw)
    }
    fn run(&self, s: &Session, inv: &Invocation) -> Result<(String, Value), &'static str> {
        let (mut raw, mut result) = self.send(s, &inv.argv, false, false)?;
        if inv.wait && result["pausedByHuman"] == true {
            eprintln!("[PAUSED_BY_HUMAN] Waiting for Studio to return control.");
            while result["pausedByHuman"] == true {
                thread::sleep(Duration::from_millis(500));
                let (_, status) =
                    self.send(s, &["status".into(), "--limit=1".into()], false, true)?;
                if status["ok"] != true || status["session"] != s.instance {
                    return Err("SESSION_CHANGED");
                }
                if status["paused"] == false {
                    (raw, result) = self.send(s, &inv.argv, true, false)?;
                }
            }
        }
        Ok((raw, result))
    }
}

fn persistent(s: &Session, transport: &Transport) -> Result<bool, &'static str> {
    let mut input = io::stdin().lock();
    let mut success = true;
    loop {
        let mut bytes = Vec::new();
        if std::io::Read::take(&mut input, 262146)
            .read_until(b'\n', &mut bytes)
            .map_err(|_| "INPUT_FAILED")?
            == 0
        {
            break;
        }
        if bytes.last() == Some(&b'\n') {
            bytes.pop();
        }
        if bytes.len() > 262144 {
            return Err("REQUEST_TOO_LARGE");
        }
        let parsed = serde_json::from_slice::<Vec<String>>(&bytes)
            .ok()
            .and_then(|args| command(String::new(), &args).filter(|inv| inv.argv[0] != "pipe"));
        if let Some(inv) = parsed {
            let (raw, data) = transport.run(s, &inv)?;
            println!("{raw}");
            success &= data["ok"] == true;
        } else {
            println!(
                "{}",
                json!({"ok":false,"error":"INVALID_ARGUMENTS","executed":false})
            );
            success = false;
        }
        io::stdout().flush().map_err(|_| "OUTPUT_FAILED")?;
    }
    Ok(success)
}

fn execute(
    inv: Invocation,
    s: Session,
    start: Instant,
    entry: std::time::SystemTime,
) -> Result<bool, &'static str> {
    let lookup = start.elapsed();
    let pipe = inv.argv[0] == "pipe";
    if pipe && inv.argv.len() != 1 {
        return Err("INVALID_ARGUMENTS");
    }
    let transport = Transport::connect(&s, pipe)?;
    let verified = start.elapsed();
    if pipe {
        return persistent(&s, &transport);
    }
    let (raw, result) = transport.run(&s, &inv)?;
    let ok = result["ok"] == true;
    if !inv.quiet
        || !ok
        || result["warnings"].as_array().is_some_and(|a| !a.is_empty())
        || [
            "warning",
            "refreshRequired",
            "keptOpen",
            "handoff",
            "previousHandoff",
        ]
        .iter()
        .any(|k| !matches!(result[*k], Value::Null | Value::Bool(false)))
    {
        println!("{raw}");
    }
    if env::var_os("BROWSER_KIT_NATIVE_PROFILE").is_some() {
        eprintln!(
            "{}",
            json!({"transport":if matches!(transport,Transport::Ipc(_)){"ipc"}else{"http"},"entryUnixUs":entry.duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_micros(),
                "lookupUs":lookup.as_micros(),"identityUs":(verified-lookup).as_micros(),"commandUs":(start.elapsed()-verified).as_micros()})
        );
    }
    Ok(ok)
}

fn main() -> ExitCode {
    let start = Instant::now();
    let entry = std::time::SystemTime::now();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let args: Vec<_> = env::args_os().skip(1).collect();
    let help_args = if args
        .first()
        .is_some_and(|a| a.to_string_lossy().starts_with("-s="))
    {
        &args[1..]
    } else {
        &args[..]
    };
    if help_args.len() == 2
        && ((help_args[0] == "pipe" && help_args[1] == "--help")
            || (help_args[0] == "help" && help_args[1] == "pipe"))
    {
        println!(
            r#"browser-kit -s=NAME pipe
Connect to an existing named session over local IPC.
Read one UTF-8 JSON argument array per line and return one JSON result per line.
["snap","--compact"]
["status","--limit=1"]
EOF disconnects the client. Run open, close, trace and show separately."#
        );
        return ExitCode::SUCCESS;
    }
    if args.len() == 1 && (args[0] == "--version" || args[0] == "-v") {
        // The npm package owns the CLI version, including after a source update.
        if let Some(manifest) = std::fs::read(root.join("package.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        {
            if let Some(version) = manifest["version"].as_str() {
                println!("{version}");
                return ExitCode::SUCCESS;
            }
        }
    }
    let strings: Option<Vec<_>> = args.iter().map(|a| a.to_str().map(String::from)).collect();
    if let Some(inv) = strings.as_deref().and_then(parse) {
        if let Some(s) = state::lookup(root, &inv.name) {
            return match execute(inv, s, start, entry) {
                Ok(true) => ExitCode::SUCCESS,
                Ok(false) => ExitCode::FAILURE,
                Err(e) => {
                    println!("{}", json!({"ok":false,"error":e,"executed":null}));
                    ExitCode::FAILURE
                }
            };
        }
    }
    if args.len() == 2 && args[0].to_string_lossy().starts_with("-s=") && args[1] == "pipe" {
        println!(
            "{}",
            json!({"ok":false,"error":"IPC_UNAVAILABLE","executed":false})
        );
        return ExitCode::FAILURE;
    }
    let mut node = Command::new("node");
    node.arg(root.join("cli.js")).args(&args);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let _ = node.exec();
    }
    #[cfg(windows)]
    {
        let head = args.iter().take_while(|a| *a != "--");
        let opens = head.clone().any(|a| a == "open")
            && head
                .into_iter()
                .any(|a| a.to_string_lossy().starts_with("-s="));
        let result = if opens {
            launch(&mut node)
        } else {
            node.status()
        };
        if let Ok(status) = result {
            return ExitCode::from(status.code().unwrap_or(1) as u8);
        }
    }
    println!("{}", json!({"ok":false,"error":"NODE_UNAVAILABLE"}));
    ExitCode::FAILURE
}

// A detached Windows daemon can inherit copies of the Node launcher's standard
// handles. Give it private pipes so callers waiting for EOF can finish on exit.
#[cfg(windows)]
fn launch(node: &mut Command) -> std::io::Result<std::process::ExitStatus> {
    use std::{
        io::{self, Read, Write},
        os::windows::io::AsRawHandle,
        process::Stdio,
        ptr::null_mut,
    };
    use windows_sys::Win32::Foundation::{SetHandleInformation, HANDLE_FLAG_INHERIT};
    use windows_sys::Win32::System::Pipes::PeekNamedPipe;
    // Node's execFile may already have marked the launcher's own handles
    // inheritable. Redirecting the child's stdio alone leaves those copies open.
    for handle in [
        io::stdin().as_raw_handle(),
        io::stdout().as_raw_handle(),
        io::stderr().as_raw_handle(),
    ] {
        unsafe {
            SetHandleInformation(handle, HANDLE_FLAG_INHERIT, 0);
        }
    }
    fn drain(pipe: &mut (impl Read + AsRawHandle), mut out: impl Write) -> io::Result<()> {
        let mut n = 0;
        // Only this thread reads the pipe. Never block on an inherited writer.
        if unsafe {
            PeekNamedPipe(
                pipe.as_raw_handle(),
                null_mut(),
                0,
                null_mut(),
                &mut n,
                null_mut(),
            )
        } != 0
            && n > 0
        {
            io::copy(&mut pipe.take(n.into()), &mut out)?;
            out.flush()?;
        }
        Ok(())
    }
    let mut child = node
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    loop {
        let status = child.try_wait()?;
        drain(child.stdout.as_mut().unwrap(), io::stdout().lock())?;
        drain(child.stderr.as_mut().unwrap(), io::stderr().lock())?;
        if let Some(status) = status {
            return Ok(status);
        }
        thread::sleep(Duration::from_millis(5));
    }
}
