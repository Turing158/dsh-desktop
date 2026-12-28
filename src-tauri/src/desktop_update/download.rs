use super::Asset;
use futures_util::stream::{FuturesUnordered, StreamExt};
use reqwest::{redirect, Client, Response, StatusCode};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};

pub(super) const SOURCES: &[&str] = &["GitHub", "gh-proxy.com", "ghproxy.net"];
const SAMPLE: u64 = 128 * 1024;
const NETWORK: &str = "更新包下载失败，请更换下载源或稍后重试。";
const INVALID: &str = "更新包校验失败，请更换下载源或重新检测。";

pub(super) struct Package {
    pub source: &'static str,
    pub bytes: Vec<u8>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    source: Option<&'static str>,
    received: u64,
    bytes_per_second: u64,
}

struct Source {
    name: &'static str,
    url: String,
}

fn sources(asset: &Asset, selected: Option<&str>) -> Vec<Source> {
    SOURCES
        .iter()
        .copied()
        .filter(|name| selected.is_none() || selected == Some(*name))
        .map(|name| Source {
            name,
            url: if name == "GitHub" {
                asset.url.clone()
            } else {
                format!("https://{name}/{}", asset.url)
            },
        })
        .collect()
}

fn allowed_redirect(url: &tauri::Url) -> bool {
    url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.host_str().is_some_and(|host| {
            matches!(
                host,
                "github.com"
                    | "release-assets.githubusercontent.com"
                    | "objects.githubusercontent.com"
            ) || SOURCES[1..].contains(&host)
        })
}

pub(super) async fn fetch(
    asset: &Asset,
    selected: Option<&str>,
    progress: impl Fn(Progress),
) -> Result<Package, String> {
    let client = Client::builder()
        .user_agent(concat!("dsh-desktop/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(300))
        .redirect(redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 5 && allowed_redirect(attempt.url()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|_| NETWORK)?;
    race(&client, asset, sources(asset, selected), progress).await
}

struct Transfer {
    source: &'static str,
    response: Response,
    bytes: Vec<u8>,
    started: Instant,
}

impl Transfer {
    async fn sample(client: &Client, source: &Source, size: u64) -> Result<Self, &'static str> {
        let started = Instant::now();
        let response = client.get(&source.url).send().await.map_err(|_| NETWORK)?;
        if response.status() != StatusCode::OK {
            return Err(NETWORK);
        }
        if response.content_length().is_some_and(|n| n != size) {
            return Err(INVALID);
        }
        let mut transfer = Self {
            source: source.name,
            response,
            started,
            bytes: Vec::new(),
        };
        while (transfer.bytes.len() as u64) < size.min(SAMPLE) {
            transfer.read_chunk(size).await?;
        }
        if !transfer.bytes.starts_with(b"MZ") {
            return Err(INVALID);
        }
        Ok(transfer)
    }

    async fn read_chunk(&mut self, size: u64) -> Result<(), &'static str> {
        let chunk = self
            .response
            .chunk()
            .await
            .map_err(|_| NETWORK)?
            .ok_or(INVALID)?;
        if self.bytes.len() as u64 + chunk.len() as u64 > size {
            return Err(INVALID);
        }
        self.bytes.extend_from_slice(&chunk);
        Ok(())
    }

    async fn finish(
        mut self,
        asset: &Asset,
        progress: &impl Fn(Progress),
    ) -> Result<Package, &'static str> {
        let mut last = None;
        loop {
            let received = self.bytes.len() as u64;
            if received == asset.size
                || last.map_or(true, |at: Instant| {
                    at.elapsed() >= Duration::from_millis(150)
                })
            {
                progress(Progress {
                    source: Some(self.source),
                    received,
                    bytes_per_second: (received as f64
                        / self.started.elapsed().as_secs_f64().max(0.001))
                        as u64,
                });
                last = Some(Instant::now());
            }
            if received == asset.size {
                break;
            }
            self.read_chunk(asset.size).await?;
        }
        if self.response.chunk().await.map_err(|_| NETWORK)?.is_some()
            || format!("{:x}", Sha256::digest(&self.bytes)) != asset.sha256
        {
            return Err(INVALID);
        }
        Ok(Package {
            source: self.source,
            bytes: self.bytes,
        })
    }
}

async fn race(
    client: &Client,
    asset: &Asset,
    mut remaining: Vec<Source>,
    progress: impl Fn(Progress),
) -> Result<Package, String> {
    let mut error = NETWORK;
    while !remaining.is_empty() {
        progress(Progress {
            source: None,
            received: 0,
            bytes_per_second: 0,
        });
        // Race equal amounts of real data, including connection setup. Keep the
        // winning response open and drop all other requests before continuing.
        let mut probes: FuturesUnordered<_> = remaining
            .iter()
            .map(|source| async move {
                (
                    source.name,
                    Transfer::sample(client, source, asset.size).await,
                )
            })
            .collect();
        let mut tried = Vec::new();
        let mut winner = None;
        while let Some((name, result)) = probes.next().await {
            tried.push(name);
            match result {
                Ok(transfer) => {
                    winner = Some(transfer);
                    break;
                }
                Err(reason) => error = reason,
            }
        }
        drop(probes);
        remaining.retain(|source| !tried.contains(&source.name));
        if let Some(transfer) = winner {
            match transfer.finish(asset, &progress).await {
                Ok(package) => return Ok(package),
                Err(reason) => error = reason,
            }
        }
    }
    Err(error.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::desktop_update::Distribution;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::Mutex;

    fn asset(bytes: &[u8]) -> Asset {
        Asset {
            size: bytes.len() as u64,
            sources: SOURCES,
            version: "1.3.0".into(),
            distribution: Distribution::Installer,
            sha256: format!("{:x}", Sha256::digest(bytes)),
            url: "https://github.com/Turing158/dsh-desktop/releases/download/v1.3.0/dsh-desktop-v1.3.0-installer-win-x64.exe".into(),
        }
    }

    #[test]
    fn only_fixed_sources_and_https_asset_redirects_are_allowed() {
        let asset = asset(b"MZ");
        let all = sources(&asset, None);
        assert_eq!(all[0].url, asset.url);
        assert_eq!(all.len(), 3);
        for source in &all[1..] {
            assert_eq!(source.url, format!("https://{}/{}", source.name, asset.url));
            assert_eq!(sources(&asset, Some(source.name)).len(), 1);
        }
        assert!(sources(&asset, Some("example.com")).is_empty());
        assert!(allowed_redirect(
            &"https://release-assets.githubusercontent.com/test"
                .parse()
                .unwrap()
        ));
        for url in [
            "https://ghproxy.net.example.org/",
            "http://github.com/",
            "https://user@github.com/",
            "https://localhost/",
        ] {
            assert!(!allowed_redirect(&url.parse().unwrap()));
        }
    }

    // A server may return headers immediately and then stall. Only actual
    // downloaded bytes count. The retry opens a new request after a bad digest.
    fn serve(name: &'static str, bytes: Vec<u8>, delay: Duration) -> Source {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        listener.set_nonblocking(true).unwrap();
        std::thread::spawn(move || {
            let start = Instant::now();
            while start.elapsed() < Duration::from_secs(3) {
                let Ok((mut stream, _)) = listener.accept() else {
                    std::thread::sleep(Duration::from_millis(5));
                    continue;
                };
                stream.set_nonblocking(false).unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(2)))
                    .unwrap();
                if stream.read(&mut [0; 2048]).unwrap_or(0) == 0 {
                    continue;
                }
                if write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    bytes.len()
                )
                .is_err()
                {
                    continue;
                }
                std::thread::sleep(delay);
                if stream.write_all(&bytes).is_ok() && delay.is_zero() {
                    break;
                }
            }
        });
        Source { name, url }
    }

    #[test]
    fn races_by_payload_and_retries_when_fastest_source_fails_verification() {
        let mut good = vec![0; SAMPLE as usize + 4096];
        good[..2].copy_from_slice(b"MZ");
        let mut corrupt = good.clone();
        *corrupt.last_mut().unwrap() = 1;
        let client = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(3))
            .build()
            .unwrap();
        let events = Mutex::new(Vec::new());
        let urls = vec![
            serve("slow", good.clone(), Duration::from_millis(200)),
            serve("fast", corrupt.clone(), Duration::ZERO),
        ];
        let package = tauri::async_runtime::block_on(race(&client, &asset(&good), urls, |p| {
            if let Some(name) = p.source {
                events.lock().unwrap().push(name);
            }
        }))
        .unwrap();
        assert_eq!(events.lock().unwrap()[0], "fast");
        assert_eq!(package.source, "slow");
        assert_eq!(package.bytes, good);
        for invalid in [corrupt, b"<html>".to_vec(), vec![0; good.len()]] {
            let bad = vec![serve("invalid", invalid, Duration::ZERO)];
            assert!(
                tauri::async_runtime::block_on(race(&client, &asset(&good), bad, |_| {})).is_err()
            );
        }
    }
}
