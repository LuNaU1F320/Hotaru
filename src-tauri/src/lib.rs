mod cloudflare_deploy;

use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::str::FromStr;
use std::sync::Mutex;
use std::time::Duration;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Manager, RunEvent, State};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[derive(Debug, Deserialize)]
pub struct FetchOptions {
    pub method: Option<String>,
    pub headers: Option<HashMap<String, String>>,
    pub body: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct NativeFetchResponse {
    pub ok: bool,
    pub status: u16,
    pub data: serde_json::Value,
    pub headers: HashMap<String, String>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncServerStatus {
    pub running: bool,
    pub managed_by_app: bool,
    pub pid: Option<u32>,
    pub url: String,
    pub bundled_ready: bool,
    pub message: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BundledMcpInfo {
    pub node_command: String,
    pub mcp_script_path: String,
    pub sync_script_path: String,
    pub bundled: bool,
}

pub struct SyncServerState(pub Mutex<Option<Child>>);

fn is_sync_port_listening() -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], 38124));
    TcpStream::connect_timeout(&addr, Duration::from_millis(200)).is_ok()
}

fn resolve_node_executable() -> Option<PathBuf> {
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let sidecar = exe_dir.join("hotaru-node.exe");
            if sidecar.exists() {
                return Some(sidecar);
            }
            let sidecar_no_ext = exe_dir.join("hotaru-node");
            if sidecar_no_ext.exists() {
                return Some(sidecar_no_ext);
            }
        }
    }
    let dev_sidecar = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("binaries")
        .join("hotaru-node-x86_64-pc-windows-msvc.exe");
    if dev_sidecar.exists() {
        return Some(dev_sidecar);
    }
    None
}

fn resolve_server_script(app: &AppHandle, file_name: &str) -> Option<PathBuf> {
    let candidates = [
        app.path()
            .resolve(format!("resources/server/{}", file_name), BaseDirectory::Resource)
            .ok(),
        app.path()
            .resolve(format!("server/{}", file_name), BaseDirectory::Resource)
            .ok(),
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join("resources").join("server").join(file_name))),
        Some(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join("server")
                .join(file_name),
        ),
    ];

    candidates
        .into_iter()
        .flatten()
        .find(|p| p.exists())
        .map(|p| strip_verbatim_drive_prefix(&p))
}

/// Tauri resolves resources as `\\?\C:\...`; Node cannot load a main script from that form
/// (realpath fails with EISDIR on `C:`), so drive paths are passed without the prefix.
pub fn strip_verbatim_drive_prefix(path: &std::path::Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\") {
        let bytes = rest.as_bytes();
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return PathBuf::from(rest);
        }
    }
    path.to_path_buf()
}

fn sync_server_log_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_log_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join("sync-server.log"))
}

fn cleanup_child_if_exited(guard: &mut Option<Child>) -> Option<u32> {
    if let Some(child) = guard.as_mut() {
        match child.try_wait() {
            Ok(Some(_)) => {
                *guard = None;
                None
            }
            Ok(None) => Some(child.id()),
            Err(_) => {
                *guard = None;
                None
            }
        }
    } else {
        None
    }
}

#[tauri::command]
fn get_sync_server_status(
    app: AppHandle,
    state: State<'_, SyncServerState>,
) -> SyncServerStatus {
    let mut guard = state.0.lock().expect("sync server mutex poisoned");
    let pid = cleanup_child_if_exited(&mut guard);
    let port_open = is_sync_port_listening();
    let bundled_ready =
        resolve_node_executable().is_some() && resolve_server_script(&app, "sync-server.cjs").is_some();

    SyncServerStatus {
        running: pid.is_some() || port_open,
        managed_by_app: pid.is_some(),
        pid,
        url: "ws://127.0.0.1:38124".to_string(),
        bundled_ready,
        message: if pid.is_none() && port_open {
            Some("외부에서 실행 중인 Sync 서버(:38124)가 감지되었습니다.".to_string())
        } else {
            None
        },
    }
}

#[tauri::command]
fn start_sync_server(
    app: AppHandle,
    state: State<'_, SyncServerState>,
    api_token: String,
    expose_network: Option<bool>,
) -> Result<SyncServerStatus, String> {
    // The bundled server is never started without a token, and only binds to all interfaces
    // when the user explicitly opts in to Tailscale/LAN sharing.
    let api_token = api_token.trim().to_string();
    if !is_valid_sync_token(&api_token) {
        return Err("Sync API 토큰이 유효하지 않습니다 (영문/숫자/-/_ 32자 이상).".to_string());
    }
    let bind_host = if expose_network.unwrap_or(false) { "0.0.0.0" } else { "127.0.0.1" };

    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(pid) = cleanup_child_if_exited(&mut guard) {
        return Ok(SyncServerStatus {
            running: true,
            managed_by_app: true,
            pid: Some(pid),
            url: "ws://127.0.0.1:38124".to_string(),
            bundled_ready: true,
            message: Some("내장 Sync 서버가 이미 실행 중입니다.".to_string()),
        });
    }

    if is_sync_port_listening() {
        return Ok(SyncServerStatus {
            running: true,
            managed_by_app: false,
            pid: None,
            url: "ws://127.0.0.1:38124".to_string(),
            bundled_ready: true,
            message: Some("포트 38124에서 실행 중인 Sync 서버에 연결합니다.".to_string()),
        });
    }

    let node_bin = resolve_node_executable()
        .ok_or_else(|| "번들된 hotaru-node 실행 파일을 찾을 수 없습니다.".to_string())?;
    let script_path = resolve_server_script(&app, "sync-server.cjs")
        .ok_or_else(|| "번들된 sync-server.cjs 스크립트를 찾을 수 없습니다.".to_string())?;

    // Server output goes to a log file so a failed start can be diagnosed.
    let log_path = sync_server_log_path(&app);
    let (stdout, stderr) = match log_path.as_ref().and_then(|p| std::fs::File::create(p).ok()) {
        Some(file) => match file.try_clone() {
            Ok(clone) => (Stdio::from(file), Stdio::from(clone)),
            Err(_) => (Stdio::from(file), Stdio::null()),
        },
        None => (Stdio::null(), Stdio::null()),
    };

    let mut cmd = Command::new(&node_bin);
    cmd.arg(&script_path)
        .env("PORT", "38124")
        .env("HOST", bind_host)
        .env("SYNC_API_TOKEN", &api_token)
        .stdin(Stdio::null())
        .stdout(stdout)
        .stderr(stderr);

    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let child = cmd
        .spawn()
        .map_err(|e| format!("내장 Sync 서버 시작 실패: {}", e))?;
    let pid = child.id();
    *guard = Some(child);

    // Wait briefly until port 38124 accepts connections, and report an early exit instead of success.
    for _ in 0..30 {
        if is_sync_port_listening() {
            break;
        }
        if cleanup_child_if_exited(&mut guard).is_none() {
            let tail = log_path
                .as_ref()
                .and_then(|p| std::fs::read_to_string(p).ok())
                .map(|text| {
                    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
                    lines[lines.len().saturating_sub(5)..].join("\n")
                })
                .unwrap_or_default();
            let log_hint = log_path
                .as_ref()
                .map(|p| format!(" (로그: {})", p.display()))
                .unwrap_or_default();
            return Err(format!("내장 Sync 서버가 시작 직후 종료되었습니다{}\n{}", log_hint, tail));
        }
        std::thread::sleep(Duration::from_millis(100));
    }

    Ok(SyncServerStatus {
        running: true,
        managed_by_app: true,
        pid: Some(pid),
        url: "ws://127.0.0.1:38124".to_string(),
        bundled_ready: true,
        message: Some("내장 Sync & MCP 서버(:38124)가 시작되었습니다.".to_string()),
    })
}

#[tauri::command]
fn stop_sync_server(
    app: AppHandle,
    state: State<'_, SyncServerState>,
) -> Result<SyncServerStatus, String> {
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    let port_open = is_sync_port_listening();
    let bundled_ready =
        resolve_node_executable().is_some() && resolve_server_script(&app, "sync-server.cjs").is_some();

    Ok(SyncServerStatus {
        running: port_open,
        managed_by_app: false,
        pid: None,
        url: "ws://127.0.0.1:38124".to_string(),
        bundled_ready,
        message: Some(if port_open {
            "앱 내 서버는 중지했으나 외부 Sync 서버가 계속 실행 중입니다.".to_string()
        } else {
            "내장 Sync 서버가 중지되었습니다.".to_string()
        }),
    })
}

#[tauri::command]
fn get_bundled_mcp_info(app: AppHandle) -> BundledMcpInfo {
    let node_path = resolve_node_executable();
    let mcp_path = resolve_server_script(&app, "hotaru-mcp-server.cjs");
    let sync_path = resolve_server_script(&app, "sync-server.cjs");
    let bundled = node_path.is_some() && mcp_path.is_some();

    BundledMcpInfo {
        node_command: node_path
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|| "node".to_string()),
        mcp_script_path: mcp_path
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|| "<HOTARU_INSTALL_DIR>/resources/server/hotaru-mcp-server.cjs".to_string()),
        sync_script_path: sync_path
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|| "<HOTARU_INSTALL_DIR>/resources/server/sync-server.cjs".to_string()),
        bundled,
    }
}

pub fn is_valid_sync_token(token: &str) -> bool {
    token.len() >= 32
        && token.len() <= 256
        && token.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn is_tailscale_ipv4(host: &str) -> bool {
    if let Ok(ip) = Ipv4Addr::from_str(host) {
        let octets = ip.octets();
        // RFC 6598 CGNAT range used by Tailscale: 100.64.0.0/10 (100.64.0.0 - 100.127.255.255)
        return octets[0] == 100 && (64..=127).contains(&octets[1]);
    }
    false
}

/// Allowlist check:
/// - https://api.github.com/...
/// - https://api.notion.com/...
/// - http://127.0.0.1:38124/... or http://localhost:38124/... (legacy :1234 also permitted)
/// - http://<Tailscale 100.64.0.0/10>:38124/... (or :1234)
pub fn is_allowed_url(raw_url: &str) -> bool {
    if raw_url.starts_with("https://api.github.com/") || raw_url == "https://api.github.com" {
        return true;
    }
    if raw_url.starts_with("https://api.notion.com/") || raw_url == "https://api.notion.com" {
        return true;
    }
    if let Some(rest) = raw_url.strip_prefix("http://") {
        let authority = rest.split('/').next().unwrap_or("");
        if let Some((host, port)) = authority.split_once(':') {
            if port == "38124" || port == "1234" {
                return host == "127.0.0.1" || host == "localhost" || is_tailscale_ipv4(host);
            }
        }
    }
    false
}

#[tauri::command]
async fn native_fetch(
    client: tauri::State<'_, reqwest::Client>,
    url: String,
    options: Option<FetchOptions>,
) -> Result<NativeFetchResponse, String> {
    if !is_allowed_url(&url) {
        return Ok(NativeFetchResponse {
            ok: false,
            status: 403,
            data: serde_json::Value::Null,
            headers: HashMap::new(),
            error: Some(format!("허용되지 않은 API 도메인입니다: {}", url)),
        });
    }

    let opts = options.unwrap_or(FetchOptions {
        method: None,
        headers: None,
        body: None,
    });

    let method_str = opts.method.unwrap_or_else(|| "GET".to_string()).to_uppercase();
    let method = Method::from_bytes(method_str.as_bytes()).unwrap_or(Method::GET);

    let mut req_builder = client.request(method, &url);
    if let Some(headers) = opts.headers {
        for (k, v) in headers {
            req_builder = req_builder.header(&k, &v);
        }
    }
    if let Some(body) = opts.body {
        req_builder = req_builder.body(body);
    }

    match req_builder.send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let ok = resp.status().is_success();
            let mut resp_headers = HashMap::new();
            for (k, v) in resp.headers().iter() {
                if let Ok(val) = v.to_str() {
                    resp_headers.insert(k.as_str().to_lowercase(), val.to_string());
                }
            }

            let content_type = resp_headers
                .get("content-type")
                .cloned()
                .unwrap_or_default();
            let text = resp.text().await.unwrap_or_default();
            let data = if content_type.contains("application/json") {
                serde_json::from_str(&text).unwrap_or_else(|_| serde_json::Value::String(text.clone()))
            } else {
                serde_json::Value::String(text.clone())
            };

            let error = if ok {
                None
            } else {
                data.get("message")
                    .and_then(|m| m.as_str())
                    .map(|s| s.to_string())
                    .or_else(|| Some(format!("HTTP error {}", status)))
            };

            Ok(NativeFetchResponse {
                ok,
                status,
                data,
                headers: resp_headers,
                error,
            })
        }
        Err(err) => Ok(NativeFetchResponse {
            ok: false,
            status: 500,
            data: serde_json::Value::Null,
            headers: HashMap::new(),
            error: Some(err.to_string()),
        }),
    }
}

const PLAN_MARKDOWN_MAX_BYTES: u64 = 1024 * 1024;
const GANTT_FILE_MAX_BYTES: u64 = 10 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanMarkdownFile {
    pub content: String,
    pub modified_ms: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GanttFilePayload {
    pub path: String,
    pub content: String,
    pub modified_ms: u64,
}

fn modified_ms_from_metadata(metadata: &std::fs::Metadata) -> u64 {
    metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn validate_gantt_file_path(raw_path: &str) -> Result<PathBuf, String> {
    let trimmed = raw_path.trim();
    let path = std::path::Path::new(trimmed);
    if trimmed.is_empty() || !path.is_absolute() {
        return Err("간트 파일 경로는 절대 경로여야 합니다.".into());
    }
    if path
        .components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("상위 디렉터리(..)가 포함된 경로는 허용되지 않습니다.".into());
    }
    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    if !matches!(extension.as_deref(), Some("gantt") | Some("json")) {
        return Err(".gantt 또는 .json 파일만 사용할 수 있습니다.".into());
    }
    Ok(strip_verbatim_drive_prefix(path))
}

#[tauri::command]
fn read_gantt_file(file_path: String) -> Result<GanttFilePayload, String> {
    let path = validate_gantt_file_path(&file_path)?;
    let metadata = std::fs::metadata(&path).map_err(|e| format!("간트 파일을 찾을 수 없습니다: {}", e))?;
    if !metadata.is_file() {
        return Err("지정한 경로가 파일이 아닙니다.".into());
    }
    if metadata.len() > GANTT_FILE_MAX_BYTES {
        return Err("간트 파일이 너무 큽니다 (10MB 초과).".into());
    }
    let content = std::fs::read_to_string(&path).map_err(|e| format!("간트 파일 읽기 실패: {}", e))?;
    Ok(GanttFilePayload {
        path: path.to_string_lossy().into_owned(),
        content,
        modified_ms: modified_ms_from_metadata(&metadata),
    })
}

#[tauri::command]
fn write_gantt_file(file_path: String, content: String) -> Result<u64, String> {
    let path = validate_gantt_file_path(&file_path)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("상위 폴더 생성 실패: {}", e))?;
    }

    let temp_name = format!(
        ".{}.tmp-{}",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("hotaru"),
        std::process::id()
    );
    let temp_path = path.with_file_name(temp_name);
    std::fs::write(&temp_path, content.as_bytes())
        .map_err(|e| format!("임시 간트 파일 쓰기 실패: {}", e))?;

    if let Err(rename_err) = std::fs::rename(&temp_path, &path) {
        let _ = std::fs::remove_file(&temp_path);
        std::fs::write(&path, content.as_bytes())
            .map_err(|e| format!("간트 파일 저장 실패 ({}): {}", rename_err, e))?;
    }

    let metadata = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    Ok(modified_ms_from_metadata(&metadata))
}

#[tauri::command]
fn backup_gantt_file(
    app: AppHandle,
    project_id: String,
    file_path: String,
    reason: Option<String>,
) -> Result<String, String> {
    let path = validate_gantt_file_path(&file_path)?;
    if !path.is_file() {
        return Err("백업할 간트 파일이 존재하지 않습니다.".into());
    }
    let safe_project_id: String = project_id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .take(80)
        .collect();
    let folder_name = if safe_project_id.is_empty() {
        "default".to_string()
    } else {
        safe_project_id
    };
    let backup_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("앱 데이터 경로 확인 실패: {}", e))?
        .join("backups")
        .join(folder_name);
    std::fs::create_dir_all(&backup_dir).map_err(|e| format!("백업 폴더 생성 실패: {}", e))?;

    let safe_reason: String = reason
        .unwrap_or_else(|| "auto".into())
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .take(40)
        .collect();
    let ts_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("project.gantt");
    let backup_path = backup_dir.join(format!("{}_{}_{}", ts_ms, safe_reason, file_name));
    std::fs::copy(&path, &backup_path).map_err(|e| format!("간트 파일 백업 실패: {}", e))?;

    // Keep at most 20 recent backups per project.
    if let Ok(entries) = std::fs::read_dir(&backup_dir) {
        let mut files: Vec<(u64, PathBuf)> = entries
            .filter_map(|e| e.ok())
            .filter_map(|e| {
                let p = e.path();
                if !p.is_file() {
                    return None;
                }
                let m = e.metadata().ok().map(|md| modified_ms_from_metadata(&md)).unwrap_or(0);
                Some((m, p))
            })
            .collect();
        if files.len() > 20 {
            files.sort_by_key(|(m, _)| *m);
            let remove_count = files.len() - 20;
            for (_, old_path) in files.into_iter().take(remove_count) {
                let _ = std::fs::remove_file(old_path);
            }
        }
    }

    Ok(strip_verbatim_drive_prefix(&backup_path).to_string_lossy().into_owned())
}

#[tauri::command]
fn get_startup_gantt_path() -> Option<String> {
    std::env::args_os().skip(1).find_map(|arg| {
        let path = PathBuf::from(&arg);
        let ext = path.extension()?.to_str()?.to_ascii_lowercase();
        if !matches!(ext.as_str(), "gantt" | "json") {
            return None;
        }
        let resolved = if path.is_absolute() {
            path
        } else {
            std::env::current_dir().ok()?.join(path)
        };
        if resolved.is_file() {
            Some(strip_verbatim_drive_prefix(&resolved).to_string_lossy().into_owned())
        } else {
            None
        }
    })
}

/// Resolves a repository-relative markdown path and rejects anything that escapes the repository root.
pub fn resolve_plan_markdown_path(repo_root: &str, relative_path: &str) -> Result<PathBuf, String> {
    let relative = std::path::Path::new(relative_path);
    if relative_path.trim().is_empty() || relative.is_absolute() || relative.has_root() {
        return Err("저장소 기준 상대경로가 아닙니다.".into());
    }
    if relative
        .components()
        .any(|c| !matches!(c, std::path::Component::Normal(_)))
    {
        return Err("허용되지 않는 경로입니다.".into());
    }
    let extension = relative
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());
    if !matches!(extension.as_deref(), Some("md") | Some("markdown")) {
        return Err("md 파일만 연결할 수 있습니다.".into());
    }

    let root = std::fs::canonicalize(repo_root).map_err(|_| "저장소 폴더를 찾을 수 없습니다.".to_string())?;
    let target = std::fs::canonicalize(root.join(relative))
        .map_err(|_| "로컬에 파일이 없습니다.".to_string())?;
    if !target.starts_with(&root) {
        return Err("저장소 밖의 파일입니다.".into());
    }
    Ok(target)
}

#[tauri::command]
fn read_plan_markdown(repo_root: String, relative_path: String) -> Result<PlanMarkdownFile, String> {
    let path = resolve_plan_markdown_path(&repo_root, &relative_path)?;
    let metadata = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if metadata.len() > PLAN_MARKDOWN_MAX_BYTES {
        return Err("파일이 너무 큽니다 (1MB 초과).".into());
    }
    let content = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let modified_ms = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(PlanMarkdownFile { content, modified_ms })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http_client = reqwest::Client::builder()
        .user_agent(concat!("Hotaru/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("failed to build reqwest client");

    let app = tauri::Builder::default()
        .manage(http_client)
        .manage(SyncServerState(Mutex::new(None)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            native_fetch,
            get_sync_server_status,
            start_sync_server,
            stop_sync_server,
            get_bundled_mcp_info,
            read_plan_markdown,
            read_gantt_file,
            write_gantt_file,
            backup_gantt_file,
            get_startup_gantt_path,
            cloudflare_deploy::cf_list_accounts,
            cloudflare_deploy::cf_deploy_worker
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<SyncServerState>() {
                if let Ok(mut guard) = state.0.lock() {
                    if let Some(mut child) = guard.take() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{
        is_allowed_url, is_valid_sync_token, read_gantt_file, resolve_plan_markdown_path,
        strip_verbatim_drive_prefix, validate_gantt_file_path, write_gantt_file,
    };
    use std::path::{Path, PathBuf};

    #[test]
    fn strips_verbatim_prefix_only_for_drive_paths() {
        assert_eq!(
            strip_verbatim_drive_prefix(Path::new(r"\\?\C:\Program Files\Hotaru\resources\server\sync-server.cjs")),
            PathBuf::from(r"C:\Program Files\Hotaru\resources\server\sync-server.cjs")
        );
        assert_eq!(
            strip_verbatim_drive_prefix(Path::new(r"\\?\UNC\server\share\a.cjs")),
            PathBuf::from(r"\\?\UNC\server\share\a.cjs")
        );
        assert_eq!(
            strip_verbatim_drive_prefix(Path::new(r"C:\a\b.cjs")),
            PathBuf::from(r"C:\a\b.cjs")
        );
    }

    #[test]
    fn allows_github_and_notion_apis() {
        assert!(is_allowed_url("https://api.github.com/repos/foo/bar"));
        assert!(is_allowed_url("https://api.notion.com/v1/databases/123"));
    }

    #[test]
    fn allows_local_and_tailscale_sync_bridge() {
        assert!(is_allowed_url("http://127.0.0.1:38124/api/integrations/config"));
        assert!(is_allowed_url("http://localhost:38124/api/health"));
        assert!(is_allowed_url("http://100.64.0.1:38124/api/briefing"));
        assert!(is_allowed_url("http://100.101.202.3:38124/mcp"));
        assert!(is_allowed_url("http://127.0.0.1:1234/api/integrations/config"));
        assert!(is_allowed_url("http://100.127.255.254:1234/api/milestones"));
    }

    #[test]
    fn blocks_untrusted_domains_and_ports() {
        assert!(!is_allowed_url("https://evil.com/steal"));
        assert!(!is_allowed_url("https://api.github.com.evil.com/repos"));
        assert!(!is_allowed_url("http://169.254.169.254/latest/meta-data/"));
        assert!(!is_allowed_url("http://100.128.0.1:1234/api/health"));
        assert!(!is_allowed_url("http://100.64.0.1:8080/other"));
        assert!(!is_allowed_url("http://127.0.0.1:9999/secret"));
    }

    #[test]
    fn sync_token_requires_length_and_safe_charset() {
        assert!(is_valid_sync_token(&"a1".repeat(16)));
        assert!(is_valid_sync_token("0123456789abcdef0123456789abcdef-_AZ"));
        assert!(!is_valid_sync_token(""));
        assert!(!is_valid_sync_token("short-token"));
        assert!(!is_valid_sync_token(&format!("{} bad", "a".repeat(32))));
        assert!(!is_valid_sync_token(&format!("{}&x=1", "a".repeat(32))));
    }

    #[test]
    fn plan_markdown_path_stays_inside_repo() {
        let root = std::env::temp_dir().join("hotaru-plan-path-test");
        let docs = root.join("docs");
        std::fs::create_dir_all(&docs).unwrap();
        std::fs::write(docs.join("plan.md"), "# Plan").unwrap();
        std::fs::write(root.join("notes.txt"), "x").unwrap();
        let root_str = root.to_str().unwrap();

        assert!(resolve_plan_markdown_path(root_str, "docs/plan.md").is_ok());
        assert!(resolve_plan_markdown_path(root_str, "docs/missing.md").is_err());
        assert!(resolve_plan_markdown_path(root_str, "notes.txt").is_err());
        assert!(resolve_plan_markdown_path(root_str, "../outside.md").is_err());
        assert!(resolve_plan_markdown_path(root_str, "docs/../../outside.md").is_err());
        let absolute = docs.join("plan.md");
        assert!(resolve_plan_markdown_path(root_str, absolute.to_str().unwrap()).is_err());
    }

    #[test]
    fn gantt_file_path_validation_and_roundtrip() {
        let root = std::env::temp_dir().join("hotaru-gantt-file-test");
        let _ = std::fs::remove_dir_all(&root);
        let target = root.join("nested").join("roadmap.gantt");
        let target_str = target.to_str().unwrap().to_string();

        assert!(validate_gantt_file_path("relative/roadmap.gantt").is_err());
        assert!(validate_gantt_file_path(root.join("roadmap.txt").to_str().unwrap()).is_err());
        assert!(validate_gantt_file_path(root.join("..").join("roadmap.gantt").to_str().unwrap()).is_err());
        assert!(validate_gantt_file_path(&target_str).is_ok());

        let mtime = write_gantt_file(target_str.clone(), "{\"name\":\"Test\",\"milestones\":[]}\n".into()).unwrap();
        assert!(mtime > 0);
        let loaded = read_gantt_file(target_str).unwrap();
        assert_eq!(loaded.content, "{\"name\":\"Test\",\"milestones\":[]}\n");
        assert!(loaded.modified_ms >= mtime);
        let _ = std::fs::remove_dir_all(&root);
    }
}
