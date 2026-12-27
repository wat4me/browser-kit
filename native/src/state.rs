use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{env, fs, io, path::Path};

#[cfg(windows)]
fn alive(pid: u32) -> bool {
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
    };
    // A denied query takes the compatibility path, never proof of a stale PID.
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return false;
        }
        let mut code = 0;
        let running = GetExitCodeProcess(h, &mut code) != 0 && code == 259;
        CloseHandle(h);
        running
    }
}
#[cfg(unix)]
fn alive(pid: u32) -> bool {
    pid <= i32::MAX as u32 && unsafe { libc::kill(pid as i32, 0) == 0 }
}

// Match lib/version.js. A changed tree must use the Node warning/legacy path.
fn stamp(root: &Path) -> io::Result<String> {
    fn add(root: &Path, name: &str, h: &mut Sha256) -> io::Result<()> {
        let bytes = fs::read(root.join(name))?;
        h.update(format!("{}\0{}\0", name, bytes.len()));
        h.update(bytes);
        Ok(())
    }
    fn visit(root: &Path, dir: &str, h: &mut Sha256) -> io::Result<()> {
        let mut files = fs::read_dir(root.join(dir))?.collect::<io::Result<Vec<_>>>()?;
        files.sort_by_key(|e| e.file_name());
        for file in files {
            let kind = file.file_type()?;
            let name = format!("{dir}/{}", file.file_name().to_string_lossy());
            if kind.is_dir() {
                visit(root, &name, h)?
            } else if kind.is_file()
                && matches!(
                    file.path().extension().and_then(|s| s.to_str()),
                    Some("js" | "cjs" | "mjs" | "html" | "css" | "svg")
                )
            {
                add(root, &name, h)?;
            }
        }
        Ok(())
    }
    let mut h = Sha256::new();
    for name in ["package.json", "index.js", "cli.js"] {
        add(root, name, &mut h)?
    }
    for dir in ["lib", "studio"] {
        visit(root, dir, &mut h)?
    }
    Ok(format!("{:x}", h.finalize())[..16].to_owned())
}

pub struct Session {
    pub pid: u32,
    pub ipc: Option<String>,
    pub base: String,
    pub instance: String,
    pub token: String,
}

pub fn lookup(root: &Path, name: &str) -> Option<Session> {
    if name.is_empty()
        || name.len() > 64
        || !name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    {
        return None;
    }
    let cwd = dunce::canonicalize(".").ok()?;
    let dir = cwd.to_str()?;
    let key = if cfg!(windows) {
        dir.to_lowercase()
    } else {
        dir.to_owned()
    };
    let project = format!("{:x}", Sha256::digest(key.as_bytes()));
    let home = env::var_os("BROWSER_KIT_HOME")
        .filter(|v| !v.is_empty())
        .map(std::path::PathBuf::from)
        .or_else(|| env::home_dir().map(|p| p.join(".browser-kit")))?;
    let path = home
        .join(".sessions")
        .join(&project)
        .join(format!("{name}.json"));
    let v: Value = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
    let pid = u32::try_from(v["pid"].as_u64()?).ok()?;
    let port = u16::try_from(v["port"].as_u64()?).ok()?;
    if port == 0
        || pid == 0
        || v["nativeCli"] != 1
        || v["projectId"] != project
        || !v["viewerToken"].is_string()
        || !alive(pid)
        || v["codeStamp"] != stamp(root).ok()?
    {
        return None;
    }
    let token = v["token"].as_str()?.to_owned();
    let instance = v["session"].as_str()?.to_owned();
    if token.is_empty() || instance.is_empty() {
        return None;
    }
    Some(Session {
        pid,
        ipc: v["nativeIpc"].as_str().map(str::to_owned),
        base: format!("http://127.0.0.1:{port}"),
        instance,
        token,
    })
}
