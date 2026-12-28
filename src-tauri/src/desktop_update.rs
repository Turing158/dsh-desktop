//! Desktop releases are independent of the npm-based dsh runtime updates.

mod download;
mod install;

use crate::remote_control::Identity;
use crate::state::{Phase, Shared};
use futures_util::future::{AbortHandle, Abortable};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewWindow};
use uuid::Uuid;

const RELEASES_API: &str = "https://api.github.com/repos/Turing158/dsh-desktop/releases?per_page=1";
const MAX_RESPONSE_BYTES: usize = 1024 * 1024;
const MAX_PACKAGE_BYTES: u64 = 128 * 1024 * 1024;
const STALE: &str = "更新包已失效，请重新检测。";
const BUSY: &str = "软件更新正在进行中。";

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
    name: Option<String>,
    body: Option<String>,
    published_at: Option<String>,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

#[derive(Debug, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
    size: u64,
    digest: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Distribution {
    Installer,
    Single,
}

fn distribution() -> Option<Distribution> {
    if !cfg!(windows) {
        return None;
    }
    if cfg!(feature = "offline") {
        // Legacy portable bundles have their own runtime and no matching release asset.
        return crate::bundled_runtime::allows_system_node().then_some(Distribution::Installer);
    }
    // System-runtime releases can run the executable with embedded plugins.
    // Never overwrite the development executable in target/debug.
    (cfg!(feature = "single") || !cfg!(debug_assertions)).then_some(Distribution::Single)
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
struct Asset {
    size: u64,
    sources: &'static [&'static str],
    #[serde(skip)]
    version: String,
    #[serde(skip)]
    url: String,
    #[serde(skip)]
    sha256: String,
    #[serde(skip)]
    distribution: Distribution,
}

fn select_asset(
    release: &GithubRelease,
    version: &Version,
    distribution: Distribution,
    arch: &str,
) -> Option<Asset> {
    let arch = match arch {
        "x86_64" => "x64",
        "x86" => "x86",
        _ => return None,
    };
    let variant = match distribution {
        Distribution::Installer => "-installer",
        Distribution::Single => "",
    };
    let name = format!("dsh-desktop-v{version}{variant}-win-{arch}.exe");
    let tag = &release.tag_name;
    if tag != &format!("v{version}") && tag != &version.to_string() {
        return None;
    }
    let url = format!("https://github.com/Turing158/dsh-desktop/releases/download/{tag}/{name}");
    let asset = release
        .assets
        .iter()
        .find(|a| a.name == name && a.browser_download_url == url)?;
    let hash = asset.digest.as_deref()?.strip_prefix("sha256:")?;
    if !(2..=MAX_PACKAGE_BYTES).contains(&asset.size)
        || hash.len() != 64
        || !hash.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return None;
    }
    Some(Asset {
        size: asset.size,
        sources: download::SOURCES,
        version: version.to_string(),
        url,
        sha256: hash.to_ascii_lowercase(),
        distribution,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    version: String,
    name: String,
    notes: String,
    published_at: Option<String>,
    prerelease: bool,
    url: String,
    update_available: bool,
    download: Option<Asset>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopUpdate {
    current: String,
    release: Option<Release>,
    ready_source: Option<&'static str>,
}

#[derive(Default)]
pub struct Updater(Mutex<Cache>);

#[derive(Default)]
struct Cache {
    offer: Option<Asset>,
    active: Option<(Uuid, AbortHandle)>,
    ready: Option<Arc<download::Package>>,
    installing: bool,
}

impl Cache {
    fn require_idle(&self) -> Result<(), String> {
        if self.active.is_some() || self.installing {
            return Err(BUSY.into());
        }
        Ok(())
    }

    fn update_offer(&mut self, info: &mut DesktopUpdate) -> Result<(), String> {
        self.require_idle()?;
        let offer = info.release.as_ref().and_then(|r| r.download.clone());
        if self.offer != offer {
            self.ready = None;
            self.offer = offer;
        }
        info.ready_source = self.ready.as_ref().map(|package| package.source);
        Ok(())
    }

    fn asset(&self, version: &str) -> Result<&Asset, String> {
        self.offer
            .as_ref()
            .filter(|a| a.version == version)
            .ok_or_else(|| STALE.into())
    }
}

fn release_url(value: &str) -> Result<tauri::Url, String> {
    let url = tauri::Url::parse(value).map_err(|_| "发布页地址无效")?;
    if url.scheme() != "https"
        || url.host_str() != Some("github.com")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !url
            .path()
            .starts_with("/Turing158/dsh-desktop/releases/tag/")
        || url.path().trim_end_matches('/').ends_with("/tag")
    {
        return Err("发布页地址无效".into());
    }
    Ok(url)
}

fn parse_release(
    bytes: &[u8],
    current: &str,
    distribution: Option<Distribution>,
) -> Result<DesktopUpdate, String> {
    let releases: Vec<GithubRelease> =
        serde_json::from_slice(bytes).map_err(|_| "GitHub 返回的更新数据无效，请重新检测。")?;
    let current_version = Version::parse(current).map_err(|_| "无法识别当前软件版本。")?;
    let release = releases.into_iter().next().filter(|release| !release.draft);
    let release = release
        .map(|release| {
            let version = Version::parse(release.tag_name.trim().trim_start_matches('v'))
                .map_err(|_| "无法识别发布版本，请前往 GitHub 查看。")?;
            let url = release_url(&release.html_url)?;
            let update_available = version.cmp_precedence(&current_version).is_gt();
            let download = distribution
                .filter(|_| update_available)
                .and_then(|kind| select_asset(&release, &version, kind, std::env::consts::ARCH));
            Ok::<_, String>(Release {
                update_available,
                download,
                version: version.to_string(),
                name: release
                    .name
                    .filter(|name| !name.trim().is_empty())
                    .unwrap_or(release.tag_name),
                notes: release.body.unwrap_or_default(),
                published_at: release.published_at,
                prerelease: release.prerelease || !version.pre.is_empty(),
                url: url.to_string(),
            })
        })
        .transpose()?;
    Ok(DesktopUpdate {
        current: current.to_owned(),
        release,
        ready_source: None,
    })
}

fn caller(window: &WebviewWindow) -> Result<(), String> {
    let url = window.url().map_err(|e| e.to_string())?;
    let shared = window.state::<Shared>();
    let state = shared.lock().map_err(|_| "后台状态不可用")?;
    let allowed = match &state.phase {
        Phase::Running { url: expected, .. } => expected
            .parse::<tauri::Url>()
            .is_ok_and(|expected| url.scheme() == "http" && url.origin() == expected.origin()),
        _ => false,
    };
    if window.label() != "main"
        || !allowed
        || state.ui.phase == crate::ui_snapshot::UiPhase::Exiting
    {
        return Err("请在当前桌面应用中检测软件更新。".into());
    }
    Ok(())
}

pub fn authorize_backend(app: &AppHandle, instance: u64, url: &str) -> Result<(), String> {
    let url = url.parse::<tauri::Url>().map_err(|e| e.to_string())?;
    app.add_capability(serde_json::json!({
        "identifier": format!("desktop-update-backend-{instance}"), "windows": ["main"], "local": false,
        "remote": { "urls": [format!("{}/*", url.origin().ascii_serialization())] },
        "permissions": ["allow-desktop-update"]
    }).to_string()).map_err(|e| e.to_string())
}

async fn check(current: &str, distribution: Option<Distribution>) -> Result<DesktopUpdate, String> {
    let client = reqwest::Client::builder()
        .user_agent(concat!("dsh-desktop/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "无法连接 GitHub，请检查网络后重试。")?;
    let network_error = |error: reqwest::Error| -> String {
        if error.is_timeout() {
            "检测软件更新超时，请重试。"
        } else {
            "无法连接 GitHub，请检查网络后重试。"
        }
        .into()
    };
    let mut response = client
        .get(RELEASES_API)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(network_error)?;
    if matches!(response.status().as_u16(), 403 | 429) {
        return Err("GitHub 暂时限制了请求，请稍后重试。".into());
    }
    if !response.status().is_success() {
        return Err(format!("GitHub HTTP {}", response.status().as_u16()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err("GitHub 返回的更新数据过大。".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    parse_release(&bytes, current, distribution)
}

#[tauri::command]
pub async fn check_desktop_update(window: WebviewWindow) -> Result<DesktopUpdate, String> {
    caller(&window)?;
    let current = window.app_handle().package_info().version.to_string();
    let mut info = check(&current, distribution()).await?;
    caller(&window)?;
    window
        .state::<Updater>()
        .0
        .lock()
        .map_err(|_| STALE)?
        .update_offer(&mut info)?;
    Ok(info)
}

#[tauri::command]
pub async fn download_desktop_update(
    window: WebviewWindow,
    identity: Identity,
    target_version: String,
    request_id: Uuid,
    source: Option<String>,
    on_progress: tauri::ipc::Channel<download::Progress>,
) -> Result<&'static str, String> {
    crate::remote_control::caller(&window, identity).map_err(|e| e.message)?;
    let updater = window.state::<Updater>();
    let (abort, registration) = AbortHandle::new_pair();
    let asset = {
        let mut cache = updater.0.lock().map_err(|_| STALE)?;
        cache.require_idle()?;
        let asset = cache.asset(&target_version)?.clone();
        cache.active = Some((request_id, abort));
        asset
    };
    let task = download::fetch(&asset, source.as_deref(), |status| {
        let _ = on_progress.send(status);
    });
    let result = Abortable::new(task, registration).await;
    let mut cache = updater.0.lock().map_err(|_| STALE)?;
    let (_, handle) = cache.active.take().ok_or(STALE)?;
    if handle.is_aborted() {
        return Err("更新已取消。".into());
    }
    let package = result.map_err(|_| "更新已取消。")??;
    let source = package.source;
    cache.ready = Some(Arc::new(package));
    Ok(source)
}

#[tauri::command]
pub fn cancel_desktop_update(
    window: WebviewWindow,
    identity: Identity,
    request_id: Uuid,
) -> Result<(), String> {
    crate::remote_control::caller(&window, identity).map_err(|e| e.message)?;
    let updater = window.state::<Updater>();
    let cache = updater.0.lock().map_err(|_| STALE)?;
    if let Some((id, handle)) = &cache.active {
        if *id == request_id {
            handle.abort();
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn install_desktop_update(
    window: WebviewWindow,
    identity: Identity,
    target_version: String,
) -> Result<(), String> {
    crate::remote_control::caller(&window, identity).map_err(|e| e.message)?;
    let lease = window
        .state::<crate::maintenance::MaintenanceCoordinator>()
        .begin(crate::maintenance::Kind::Install)
        .map_err(|_| "请等待其他维护操作完成后再安装更新。")?;
    let app = window.app_handle().clone();
    let updater = app.state::<Updater>();
    let (asset, package) = {
        let mut cache = updater.0.lock().map_err(|_| STALE)?;
        cache.require_idle()?;
        let asset = cache.asset(&target_version)?.clone();
        let package = cache.ready.clone().ok_or(STALE)?;
        cache.installing = true;
        (asset, package)
    };
    let result = tauri::async_runtime::spawn_blocking(move || {
        let _lease = lease;
        install::apply(&window, identity, &asset, &package.bytes)
    })
    .await
    .unwrap_or_else(|_| Err("无法启动软件更新，请重试。".into()));
    if result.is_err() {
        updater.0.lock().map_err(|_| STALE)?.installing = false;
    }
    result
}

#[tauri::command]
pub fn open_desktop_release(window: WebviewWindow, url: String) -> Result<(), String> {
    caller(&window)?;
    let url = release_url(&url)?;
    #[cfg(windows)]
    {
        use crate::dsh::CommandExt;
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", url.as_str()])
            .creation_flags_no_window()
            .spawn()
            .map_err(|_| "无法打开发布页，请重试。")?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = url;
        Err("仅支持 Windows".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload(tag: &str) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!([{
            "tag_name": tag, "html_url": format!("https://github.com/Turing158/dsh-desktop/releases/tag/{tag}"),
            "name": "Desktop release", "body": "## Changes\n- Fix", "published_at": "2026-10-05T14:59:05Z"
        }])).unwrap()
    }

    fn release_with_assets() -> GithubRelease {
        let mut releases: Vec<GithubRelease> = serde_json::from_slice(&payload("v1.3.0")).unwrap();
        let mut release = releases.remove(0);
        for suffix in [
            "-win-x86",
            "-installer-win-x64",
            "-win-x64",
            "-installer-win-x86",
        ] {
            let name = format!("dsh-desktop-v1.3.0{suffix}.exe");
            release.assets.push(GithubAsset {
                browser_download_url: format!(
                    "https://github.com/Turing158/dsh-desktop/releases/download/v1.3.0/{name}"
                ),
                name,
                digest: Some(format!("sha256:{}", "ab".repeat(32))),
                size: 5000,
            });
        }
        release
    }

    #[test]
    fn selects_exact_distribution_and_architecture_with_trusted_metadata() {
        let mut release = release_with_assets();
        let version = Version::new(1, 3, 0);
        for (arch, suffix) in [("x86", "x86"), ("x86_64", "x64")] {
            for (kind, label) in [
                (Distribution::Single, ""),
                (Distribution::Installer, "-installer"),
            ] {
                let asset = select_asset(&release, &version, kind, arch).unwrap();
                assert!(asset
                    .url
                    .ends_with(&format!("/dsh-desktop-v1.3.0{label}-win-{suffix}.exe")));
                assert_eq!(asset.sha256, "ab".repeat(32));
            }
        }
        assert!(select_asset(&release, &version, Distribution::Single, "aarch64").is_none());
        let single =
            |release: &GithubRelease| select_asset(release, &version, Distribution::Single, "x86");
        release.assets[0].size = MAX_PACKAGE_BYTES + 1;
        assert!(single(&release).is_none());
        release.assets[0].size = 5000;
        release.assets[0].digest = None;
        assert!(single(&release).is_none());
        release.assets[0].digest = Some(format!("sha256:{}", "xx".repeat(32)));
        assert!(single(&release).is_none());
        release.assets[0].digest = Some(format!("sha256:{}", "00".repeat(32)));
        release.assets[0].browser_download_url = "https://example.org/update.exe".into();
        assert!(single(&release).is_none());
    }

    #[test]
    fn prepared_bytes_are_bound_to_the_checked_release_and_digest() {
        let mut info = parse_release(&payload("v1.3.0"), "1.2.0", None).unwrap();
        info.release.as_mut().unwrap().download = select_asset(
            &release_with_assets(),
            &Version::new(1, 3, 0),
            Distribution::Single,
            "x86",
        );
        let mut cache = Cache::default();
        cache.update_offer(&mut info).unwrap();
        assert!(cache.asset("1.2.0").is_err());
        assert!(cache.asset("1.3.0").is_ok());
        cache.ready = Some(Arc::new(download::Package {
            source: "GitHub",
            bytes: vec![],
        }));
        cache.update_offer(&mut info).unwrap();
        assert_eq!(info.ready_source, Some("GitHub"));
        info.release
            .as_mut()
            .unwrap()
            .download
            .as_mut()
            .unwrap()
            .sha256 = "cd".repeat(32);
        cache.update_offer(&mut info).unwrap();
        assert!(cache.ready.is_none() && info.ready_source.is_none());
    }

    #[test]
    #[ignore = "downloads the public installer into memory for verification only"]
    fn downloads_live_github_asset() {
        tauri::async_runtime::block_on(async {
            let info = check("0.0.0", Some(Distribution::Installer)).await.unwrap();
            let asset = info.release.unwrap().download.unwrap();
            let package = download::fetch(&asset, None, |_| {}).await.unwrap();
            println!(
                "Verified {} bytes via {} for {}",
                package.bytes.len(),
                package.source,
                asset.version
            );
        })
    }

    #[test]
    fn compares_semver_without_offering_downgrades_or_build_metadata_updates() {
        for (current, tag, available) in [
            ("0.1.0", "v0.1.0", false),
            ("0.1.9", "v0.1.10", true),
            ("0.2.0", "v0.1.10", false),
            ("1.0.0-rc.2", "v1.0.0-rc.10", true),
            ("1.0.0", "v1.0.0-rc.10", false),
            ("1.0.0-rc.1", "v1.0.0", true),
            ("1.0.0+local", "v1.0.0+release", false),
        ] {
            let info = parse_release(&payload(tag), current, None).unwrap();
            assert_eq!(info.current, current);
            assert_eq!(
                info.release.unwrap().update_available,
                available,
                "{current} -> {tag}"
            );
        }
    }

    #[test]
    fn handles_empty_releases_missing_optional_fields_and_invalid_data() {
        assert!(parse_release(b"[]", "0.1.0", None)
            .unwrap()
            .release
            .is_none());
        let mut data: serde_json::Value = serde_json::from_slice(&payload("v0.2.0-rc.1")).unwrap();
        data[0]["name"] = serde_json::Value::Null;
        data[0]["body"] = serde_json::Value::Null;
        data[0]["published_at"] = serde_json::Value::Null;
        let info = parse_release(&serde_json::to_vec(&data).unwrap(), "0.1.0", None)
            .unwrap()
            .release
            .unwrap();
        assert_eq!(info.name, "v0.2.0-rc.1");
        assert!(info.notes.is_empty() && info.prerelease);
        for bytes in [b"{}".as_slice(), b"not json", b"[{}]", &payload("invalid")] {
            assert!(parse_release(bytes, "0.1.0", None).is_err());
        }
    }

    #[test]
    fn only_opens_this_repository_release_pages() {
        assert!(
            release_url("https://github.com/Turing158/dsh-desktop/releases/tag/v0.1.0").is_ok()
        );
        for url in [
            "https://github.com/other/repo/releases/tag/v1",
            "https://github.com.evil.test/Turing158/dsh-desktop/releases/tag/v1",
            "http://github.com/Turing158/dsh-desktop/releases/tag/v1",
            "file:///C:/test.exe",
            "https://user@github.com/Turing158/dsh-desktop/releases/tag/v1",
            "https://github.com/Turing158/dsh-desktop/releases/tag/",
            "https://github.com/Turing158/dsh-desktop/releases/tag/v1?redirect=evil",
            "https://github.com/Turing158/dsh-desktop/releases/tag/../../../../other",
        ] {
            assert!(release_url(url).is_err(), "{url}");
        }
    }

    #[test]
    #[ignore = "read-only integration check against the public GitHub release API"]
    fn reads_live_github_release() {
        let info = tauri::async_runtime::block_on(check(env!("CARGO_PKG_VERSION"), distribution()))
            .unwrap();
        println!("{}", serde_json::to_string(&info).unwrap());
    }
}
