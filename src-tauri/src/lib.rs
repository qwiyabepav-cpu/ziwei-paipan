use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

const CACHE_SUBDIR: &str = "library-cache";
const PROBE_TIMEOUT_MS: u64 = 1800;
const DOWNLOAD_CONNECT_TIMEOUT_SECS: u64 = 10;
const DOWNLOAD_TIMEOUT_SECS: u64 = 180;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub platform: String,
    pub cache_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedFileInfo {
    pub doc_id: String,
    pub file_name: String,
    pub local_path: String,
    pub size_bytes: u64,
    pub updated_at: u64,
}

fn current_platform_name() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "windows"
    }
    #[cfg(target_os = "android")]
    {
        "android"
    }
    #[cfg(target_os = "macos")]
    {
        "macos"
    }
    #[cfg(target_os = "linux")]
    {
        "linux"
    }
    #[cfg(not(any(
        target_os = "windows",
        target_os = "android",
        target_os = "macos",
        target_os = "linux"
    )))]
    {
        std::env::consts::OS
    }
}

fn ensure_cache_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("failed to resolve app_local_data_dir: {e}"))?;
    let cache_dir = base_dir.join(CACHE_SUBDIR);
    std::fs::create_dir_all(&cache_dir)
        .map_err(|e| format!("failed to create library cache directory: {e}"))?;
    Ok(cache_dir)
}

fn sanitize_doc_id(raw: &str) -> String {
    let mapped: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();

    let mut collapsed = mapped;
    while collapsed.contains("__") {
        collapsed = collapsed.replace("__", "_");
    }
    let trimmed = collapsed.trim_matches('_');
    if trimmed.is_empty() {
        "doc".to_string()
    } else {
        trimmed.chars().take(64).collect()
    }
}

fn sanitize_file_name(raw: &str) -> String {
    let last_segment = raw
        .rsplit(['/', '\\'])
        .find(|part| !part.trim().is_empty())
        .unwrap_or("");

    let cleaned: String = last_segment
        .chars()
        .filter(|c| !c.is_control() && *c != '\0')
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();

    let trimmed = cleaned.trim().trim_start_matches('.');
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return "document".to_string();
    }

    if trimmed.chars().count() <= 160 {
        return trimmed.to_string();
    }

    // Preserve extension if possible when truncating overly long file names.
    if let Some((stem, ext)) = trimmed.rsplit_once('.') {
        if !ext.is_empty() && ext.chars().count() <= 24 {
            let max_stem = 160usize.saturating_sub(ext.chars().count() + 1);
            let short_stem: String = stem.chars().take(max_stem).collect();
            if !short_stem.is_empty() {
                return format!("{short_stem}.{ext}");
            }
        }
    }

    trimmed.chars().take(160).collect()
}

fn validate_http_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("URL must use http:// or https://".to_string());
    }
    Ok(trimmed.to_string())
}

fn system_time_to_millis(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn parse_cached_filename(file_name: &str) -> (String, String) {
    if let Some((doc_id, original_name)) = file_name.split_once("__") {
        if !doc_id.is_empty() && !original_name.is_empty() {
            return (doc_id.to_string(), original_name.to_string());
        }
    }
    (String::new(), file_name.to_string())
}

fn is_strict_child_file(cache_dir: &Path, candidate: &Path) -> Result<PathBuf, String> {
    let canon_cache = std::fs::canonicalize(cache_dir)
        .map_err(|e| format!("failed to canonicalize cache directory: {e}"))?;
    let canon_target = std::fs::canonicalize(candidate)
        .map_err(|e| format!("cached file not accessible: {e}"))?;

    if !canon_target.starts_with(&canon_cache) || canon_target == canon_cache {
        return Err("refusing access outside library-cache directory".to_string());
    }
    if !canon_target.is_file() {
        return Err("target path is not a regular file".to_string());
    }
    Ok(canon_target)
}

fn resolve_cached_file_strict(app: &tauri::AppHandle, local_path: &str) -> Result<PathBuf, String> {
    let trimmed = local_path.trim();
    if trimmed.is_empty() {
        return Err("localPath cannot be empty".to_string());
    }
    let cache_dir = ensure_cache_dir(app)?;
    is_strict_child_file(&cache_dir, Path::new(trimmed))
}

mod commands {
    use super::*;

    #[tauri::command]
    pub fn get_platform_info(app: tauri::AppHandle) -> Result<PlatformInfo, String> {
        let cache_dir = ensure_cache_dir(&app)?;
        Ok(PlatformInfo {
            platform: current_platform_name().to_string(),
            cache_dir: cache_dir.to_string_lossy().to_string(),
        })
    }

    #[tauri::command]
    pub async fn probe_server_urls(urls: Vec<String>) -> Result<Option<String>, String> {
        let candidates: Vec<(usize, String)> = urls
            .into_iter()
            .map(|u| u.trim().trim_end_matches('/').to_string())
            .filter(|u| u.starts_with("http://") || u.starts_with("https://"))
            .enumerate()
            .collect();

        if candidates.is_empty() {
            return Ok(None);
        }

        let client = reqwest::Client::builder()
            .timeout(Duration::from_millis(PROBE_TIMEOUT_MS))
            .build()
            .map_err(|e| format!("failed to build probe HTTP client: {e}"))?;

        let mut handles = Vec::with_capacity(candidates.len());
        for (idx, base_url) in candidates {
            let client = client.clone();
            let health_url = format!("{base_url}/api/health");
            handles.push(tokio::spawn(async move {
                let healthy = match client.get(&health_url).send().await {
                    Ok(resp) if resp.status().is_success() => {
                        match resp.json::<serde_json::Value>().await {
                            Ok(json) => json.get("ok").and_then(|v| v.as_bool()) == Some(true),
                            Err(_) => false,
                        }
                    }
                    _ => false,
                };
                (idx, base_url, healthy)
            }));
        }

        let mut best: Option<(usize, String)> = None;
        for handle in handles {
            if let Ok((idx, base_url, true)) = handle.await {
                if best.as_ref().is_none_or(|(best_idx, _)| idx < *best_idx) {
                    best = Some((idx, base_url));
                }
            }
        }

        Ok(best.map(|(_, url)| url))
    }

    #[tauri::command]
    pub async fn cache_library_file(
        app: tauri::AppHandle,
        url: String,
        token: String,
        doc_id: String,
        file_name: String,
    ) -> Result<CachedFileInfo, String> {
        let validated_url = validate_http_url(&url)?;
        let cache_dir = ensure_cache_dir(&app)?;

        let safe_doc_id = sanitize_doc_id(&doc_id);
        let safe_file_name = sanitize_file_name(&file_name);
        let stored_name = format!("{safe_doc_id}__{safe_file_name}");
        let dest_path = cache_dir.join(&stored_name);

        if dest_path.parent() != Some(cache_dir.as_path()) {
            return Err("invalid destination path".to_string());
        }

        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(DOWNLOAD_CONNECT_TIMEOUT_SECS))
            .timeout(Duration::from_secs(DOWNLOAD_TIMEOUT_SECS))
            .build()
            .map_err(|e| format!("failed to build download HTTP client: {e}"))?;

        let mut req = client.get(&validated_url);
        let trimmed_token = token.trim();
        if !trimmed_token.is_empty() {
            req = req.bearer_auth(trimmed_token);
        }

        let mut resp = req
            .send()
            .await
            .map_err(|e| format!("download request failed: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("download failed with HTTP {}", resp.status().as_u16()));
        }

        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let temp_path = cache_dir.join(format!(".tmp_{safe_doc_id}_{nonce}"));

        let write_result: Result<u64, String> = async {
            let mut file = File::create(&temp_path)
                .map_err(|e| format!("failed to create temp cache file: {e}"))?;
            let mut total_bytes: u64 = 0;

            while let Some(chunk) = resp
                .chunk()
                .await
                .map_err(|e| format!("failed reading response stream: {e}"))?
            {
                file.write_all(&chunk)
                    .map_err(|e| format!("failed writing cache file: {e}"))?;
                total_bytes += chunk.len() as u64;
            }

            file.flush()
                .map_err(|e| format!("failed flushing cache file: {e}"))?;
            drop(file);

            std::fs::rename(&temp_path, &dest_path)
                .map_err(|e| format!("failed finalizing cached file: {e}"))?;

            Ok(total_bytes)
        }
        .await;

        let total_bytes = match write_result {
            Ok(bytes) => bytes,
            Err(err) => {
                let _ = std::fs::remove_file(&temp_path);
                return Err(err);
            }
        };

        let updated_at = std::fs::metadata(&dest_path)
            .and_then(|m| m.modified())
            .map(system_time_to_millis)
            .unwrap_or_else(|_| system_time_to_millis(SystemTime::now()));

        Ok(CachedFileInfo {
            doc_id: safe_doc_id,
            file_name: safe_file_name,
            local_path: dest_path.to_string_lossy().to_string(),
            size_bytes: total_bytes,
            updated_at,
        })
    }

    #[tauri::command]
    pub fn list_cached_files(app: tauri::AppHandle) -> Result<Vec<CachedFileInfo>, String> {
        let cache_dir = ensure_cache_dir(&app)?;
        let entries = std::fs::read_dir(&cache_dir)
            .map_err(|e| format!("failed to read library-cache directory: {e}"))?;

        let mut files = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(raw_name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if raw_name.starts_with('.') {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let (doc_id, file_name) = parse_cached_filename(raw_name);
            let updated_at = meta
                .modified()
                .map(system_time_to_millis)
                .unwrap_or(0);

            files.push(CachedFileInfo {
                doc_id,
                file_name,
                local_path: path.to_string_lossy().to_string(),
                size_bytes: meta.len(),
                updated_at,
            });
        }

        files.sort_by(|a, b| {
            b.updated_at
                .cmp(&a.updated_at)
                .then_with(|| a.file_name.cmp(&b.file_name))
        });

        Ok(files)
    }

    #[tauri::command]
    pub fn open_cached_file(app: tauri::AppHandle, local_path: String) -> Result<(), String> {
        let canon_path = resolve_cached_file_strict(&app, &local_path)?;
        app.opener()
            .open_path(canon_path.to_string_lossy().as_ref(), None::<&str>)
            .map_err(|e| format!("failed to open cached file: {e}"))
    }

    #[tauri::command]
    pub fn remove_cached_file(app: tauri::AppHandle, local_path: String) -> Result<(), String> {
        let canon_path = resolve_cached_file_strict(&app, &local_path)?;
        std::fs::remove_file(&canon_path)
            .map_err(|e| format!("failed to remove cached file: {e}"))
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_platform_info,
            commands::probe_server_urls,
            commands::cache_library_file,
            commands::list_cached_files,
            commands::open_cached_file,
            commands::remove_cached_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_doc_id_strips_traversal_and_double_underscores() {
        assert_eq!(sanitize_doc_id("../etc/passwd"), "etc_passwd");
        assert_eq!(sanitize_doc_id("a__b___c"), "a_b_c");
        assert_eq!(sanitize_doc_id("doc_1_"), "doc_1");
        assert_eq!(sanitize_doc_id("///"), "doc");
        assert_eq!(sanitize_doc_id("9f8e7d6c5b4a3210"), "9f8e7d6c5b4a3210");
    }

    #[test]
    fn sanitize_file_name_prevents_path_traversal() {
        assert_eq!(sanitize_file_name("../../secret.pdf"), "secret.pdf");
        assert_eq!(sanitize_file_name("C:\\temp\\..\\天机道.pdf"), "天机道.pdf");
        assert_eq!(sanitize_file_name(".."), "document");
        assert_eq!(sanitize_file_name("...hidden.txt"), "hidden.txt");
        assert_eq!(sanitize_file_name("foo:bar?.pdf"), "foo_bar_.pdf");
    }

    #[test]
    fn parse_cached_filename_recovers_doc_id_and_name() {
        let (doc_id, name) = parse_cached_filename("9f8e7d6c__天机道 终稿.pdf");
        assert_eq!(doc_id, "9f8e7d6c");
        assert_eq!(name, "天机道 终稿.pdf");
    }

    #[test]
    fn strict_child_file_blocks_escape() {
        let base = std::env::temp_dir().join(format!(
            "ziwei_tauri_test_{}",
            system_time_to_millis(SystemTime::now())
        ));
        let cache = base.join("library-cache");
        let outside = base.join("outside.txt");
        let inside = cache.join("doc1__book.pdf");

        std::fs::create_dir_all(&cache).unwrap();
        std::fs::write(&outside, b"secret").unwrap();
        std::fs::write(&inside, b"pdf").unwrap();

        assert!(is_strict_child_file(&cache, &inside).is_ok());
        assert!(is_strict_child_file(&cache, &outside).is_err());
        assert!(is_strict_child_file(&cache, &cache.join("../outside.txt")).is_err());
        assert!(is_strict_child_file(&cache, &cache).is_err());

        let _ = std::fs::remove_dir_all(&base);
    }
}
