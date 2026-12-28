use super::{Asset, Distribution, BUSY, STALE};
use crate::{dsh::CommandExt, remote_control::Identity, state::Shared, ui_snapshot::UiPhase};
use std::{
    fs,
    io::Write,
    path::Path,
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewWindow};

const START_ERROR: &str = "无法启动软件更新，请重试。";
const WRITE_ERROR: &str = "无法写入应用目录，请检查磁盘空间和目录权限。";

// The running Windows executable stays locked until process exit. Use the same
// Node runtime as the live backend, outside its job, with a private commit pipe.
fn prepare(
    node: &Path,
    exe: &Path,
    asset: &Asset,
    bytes: &[u8],
) -> Result<(tempfile::TempDir, Child), String> {
    let root = exe.parent().ok_or(WRITE_ERROR)?;
    let stage = tempfile::Builder::new()
        .prefix(".dsh-update-")
        .tempdir_in(root)
        .map_err(|_| WRITE_ERROR)?;
    fs::write(stage.path().join("update.exe"), bytes).map_err(|_| WRITE_ERROR)?;
    let mode = match asset.distribution {
        Distribution::Single => "single",
        Distribution::Installer => "installer",
    };
    let mut child = Command::new(node)
        .env_remove("NODE_OPTIONS")
        .env_remove("NODE_PATH")
        .current_dir(root)
        .args([
            "--input-type=commonjs",
            "-e",
            include_str!("install.cjs"),
            "--",
        ])
        .arg(stage.path())
        .arg(exe)
        .arg(&asset.sha256)
        .arg(mode)
        .arg(std::process::id().to_string())
        .arg(env!("CARGO_PKG_VERSION"))
        .arg(&asset.version)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags_no_window()
        .spawn()
        .map_err(|_| START_ERROR)?;
    let start = Instant::now();
    while !stage.path().join("ready").is_file() {
        if child.try_wait().map_err(|_| START_ERROR)?.is_some()
            || start.elapsed() > Duration::from_secs(15)
        {
            return Err(START_ERROR.into());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Ok((stage, child))
}

pub(super) fn apply(
    window: &WebviewWindow,
    identity: Identity,
    asset: &Asset,
    bytes: &[u8],
) -> Result<(), String> {
    let app = window.app_handle();
    let shared = app.state::<Shared>().inner().clone();
    let runtime = {
        let state = shared.lock().map_err(|_| STALE)?;
        crate::dsh_update::require_idle(&state)?;
        state.runtime.clone().ok_or(STALE)?
    };
    let exe = std::env::current_exe().map_err(|_| START_ERROR)?;
    let (stage, mut child) = prepare(&runtime.node_exe, &exe, asset, bytes)?;
    crate::remote_control::caller(window, identity).map_err(|e| e.message)?;
    let (mut process, config) = {
        let mut state = shared.lock().map_err(|_| STALE)?;
        if state.remote.applying
            || state.boot_in_progress
            || state.ui.phase != UiPhase::Active
            || state.ui.snapshot.is_some()
            || crate::remote_control::identity(&state) != identity
        {
            return Err(BUSY.into());
        }
        crate::dsh_update::require_idle(&state)?;
        let config = state.remote.active.clone().ok_or(STALE)?;
        let process = state.process.take().ok_or(STALE)?;
        state.remote.applying = true;
        state.ui.backend_instance += 1;
        state.remote.active = None;
        (process, config)
    };
    let _guard = crate::remote_control::ApplyingGuard(shared.clone());
    // A closed pipe without this byte abandons the update, including on a
    // failed session flush or if the desktop process crashes during preparation.
    let result = process.stop_for_update().and_then(|()| {
        child
            .stdin
            .take()
            .ok_or(START_ERROR)?
            .write_all(b"1")
            .map_err(|_| START_ERROR.to_string())
    });
    if let Err(error) = result {
        if process.is_running() {
            let mut state = shared.lock().map_err(|_| STALE)?;
            state.process = Some(process);
            state.ui.backend_instance = identity.backend_instance;
            state.remote.active = Some(config);
        } else {
            drop(process);
            crate::restart_backend(app, &shared, runtime, config);
        }
        return Err(error);
    }
    let _ = stage.keep();
    crate::minimal::exit(app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};

    #[test]
    fn helper_requires_matching_bytes_and_explicit_handoff() {
        let node =
            crate::dsh::find_on_path("node").expect("Node.js required for the update helper");
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("原版 desktop.exe");
        fs::write(&exe, b"original").unwrap();
        let payload = b"new";
        let asset = Asset {
            version: "1.3.0".into(),
            size: payload.len() as u64,
            sources: &[],
            url: String::new(),
            sha256: format!("{:x}", Sha256::digest(payload)),
            distribution: Distribution::Single,
        };
        assert!(prepare(&node, &exe, &asset, b"bad").is_err());
        let (_stage, mut helper) = prepare(&node, &exe, &asset, payload).unwrap();
        drop(helper.stdin.take());
        assert!(helper.wait().unwrap().success());
        assert_eq!(fs::read(&exe).unwrap(), b"original");

        let versioned = dir.path().join("原版 V0.1.0-win-x64.exe");
        let destination = dir.path().join("原版 V1.3.0-win-x64.exe");
        fs::write(&versioned, b"original").unwrap();
        fs::write(&destination, b"other").unwrap();
        assert!(prepare(&node, &versioned, &asset, payload).is_err());
        assert_eq!(fs::read(destination).unwrap(), b"other");
    }
}
