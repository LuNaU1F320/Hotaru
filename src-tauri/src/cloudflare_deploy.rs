use std::path::PathBuf;
use std::time::Duration;
use serde::{Deserialize, Serialize};
use tauri::path::BaseDirectory;
use tauri::{AppHandle, Manager, State};

const CF_API_BASE: &str = "https://api.cloudflare.com/client/v4";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudflareAccountInfo {
    pub id: String,
    pub name: String,
    pub subdomain: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudflareDeployRequest {
    pub cf_api_token: String,
    pub account_id: String,
    pub worker_name: String,
    pub api_token: String,
    pub register_subdomain: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudflareDeployResult {
    pub url: String,
    pub admin_url: String,
    pub mcp_url: String,
    pub api_token: String,
    pub subdomain: String,
    pub health_ok: bool,
}

fn is_valid_worker_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    if bytes.is_empty() || bytes.len() > 63 {
        return false;
    }
    if !bytes[0].is_ascii_lowercase() && !bytes[0].is_ascii_digit() {
        return false;
    }
    bytes
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

fn is_valid_api_token(token: &str) -> bool {
    token.len() >= 16
        && token.len() <= 256
        && token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn resolve_worker_bundle(app: &AppHandle) -> Option<PathBuf> {
    let candidates = [
        app.path()
            .resolve("resources/cloudflare/worker.mjs", BaseDirectory::Resource)
            .ok(),
        app.path()
            .resolve("cloudflare/worker.mjs", BaseDirectory::Resource)
            .ok(),
        std::env::current_exe().ok().and_then(|p| {
            p.parent()
                .map(|d| d.join("resources").join("cloudflare").join("worker.mjs"))
        }),
        Some(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join("cloudflare")
                .join("worker.mjs"),
        ),
    ];
    candidates.into_iter().flatten().find(|p| p.exists())
}

fn cf_error_message(body: &serde_json::Value, fallback: &str) -> String {
    if let Some(arr) = body.get("errors").and_then(|v| v.as_array()) {
        let msgs: Vec<String> = arr
            .iter()
            .filter_map(|e| e.get("message").and_then(|m| m.as_str()).map(|s| s.to_string()))
            .collect();
        if !msgs.is_empty() {
            return msgs.join("; ");
        }
    }
    fallback.to_string()
}

fn build_worker_multipart(boundary: &str, metadata_json: &str, worker_source: &str) -> Vec<u8> {
    let mut body = Vec::with_capacity(metadata_json.len() + worker_source.len() + 512);
    body.extend_from_slice(format!("--{}\r\n", boundary).as_bytes());
    body.extend_from_slice(
        b"Content-Disposition: form-data; name=\"metadata\"\r\nContent-Type: application/json\r\n\r\n",
    );
    body.extend_from_slice(metadata_json.as_bytes());
    body.extend_from_slice(b"\r\n");

    body.extend_from_slice(format!("--{}\r\n", boundary).as_bytes());
    body.extend_from_slice(
        b"Content-Disposition: form-data; name=\"worker.mjs\"; filename=\"worker.mjs\"\r\nContent-Type: application/javascript+module\r\n\r\n",
    );
    body.extend_from_slice(worker_source.as_bytes());
    body.extend_from_slice(format!("\r\n--{}--\r\n", boundary).as_bytes());
    body
}

#[tauri::command]
pub async fn cf_list_accounts(
    client: State<'_, reqwest::Client>,
    cf_api_token: String,
) -> Result<Vec<CloudflareAccountInfo>, String> {
    let token = cf_api_token.trim();
    if token.is_empty() {
        return Err("Cloudflare API 토큰을 입력하세요.".into());
    }

    let res = client
        .get(format!("{}/accounts?per_page=50", CF_API_BASE))
        .bearer_auth(token)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| format!("Cloudflare API 연결 실패: {}", e))?;

    let status = res.status();
    let json: serde_json::Value = res
        .json()
        .await
        .map_err(|e| format!("Cloudflare 응답 파싱 실패: {}", e))?;

    if !status.is_success() || json.get("success").and_then(|v| v.as_bool()) != Some(true) {
        return Err(cf_error_message(
            &json,
            "Cloudflare 계정 목록을 불러오지 못했습니다. API 토큰 권한(Edit Cloudflare Workers)을 확인하세요.",
        ));
    }

    let accounts = json
        .get("result")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut out = Vec::new();
    for acc in accounts {
        let id = acc
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let name = acc
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(&id)
            .to_string();
        if id.is_empty() {
            continue;
        }
        let sub_res = client
            .get(format!("{}/accounts/{}/workers/subdomain", CF_API_BASE, id))
            .bearer_auth(token)
            .timeout(Duration::from_secs(15))
            .send()
            .await;
        let subdomain = match sub_res {
            Ok(r) if r.status().is_success() => r
                .json::<serde_json::Value>()
                .await
                .ok()
                .and_then(|j| {
                    j.get("result")
                        .and_then(|r| r.get("subdomain"))
                        .and_then(|s| s.as_str())
                        .map(|s| s.to_string())
                }),
            _ => None,
        };
        out.push(CloudflareAccountInfo {
            id,
            name,
            subdomain,
        });
    }

    if out.is_empty() {
        return Err("접근 가능한 Cloudflare 계정이 없습니다. 토큰 권한을 확인하세요.".into());
    }
    Ok(out)
}

#[tauri::command]
pub async fn cf_deploy_worker(
    app: AppHandle,
    client: State<'_, reqwest::Client>,
    request: CloudflareDeployRequest,
) -> Result<CloudflareDeployResult, String> {
    let cf_token = request.cf_api_token.trim();
    let account_id = request.account_id.trim();
    let worker_name = request.worker_name.trim().to_lowercase();
    let api_token = request.api_token.trim();

    if cf_token.is_empty() || account_id.is_empty() {
        return Err("Cloudflare API 토큰과 계정이 필요합니다.".into());
    }
    if !is_valid_worker_name(&worker_name) {
        return Err("Worker 이름은 영문 소문자, 숫자, '-'만 사용할 수 있습니다 (1~63자).".into());
    }
    if !is_valid_api_token(api_token) {
        return Err("접속 토큰(API_TOKEN)은 16자 이상의 영문/숫자/-/_ 문자열이어야 합니다.".into());
    }

    // 1. Resolve or register workers.dev subdomain
    let mut subdomain = {
        let r = client
            .get(format!(
                "{}/accounts/{}/workers/subdomain",
                CF_API_BASE, account_id
            ))
            .bearer_auth(cf_token)
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(|e| format!("서브도메인 조회 실패: {}", e))?;
        if r.status().is_success() {
            r.json::<serde_json::Value>()
                .await
                .ok()
                .and_then(|j| {
                    j.get("result")
                        .and_then(|v| v.get("subdomain"))
                        .and_then(|s| s.as_str())
                        .map(|s| s.to_string())
                })
        } else {
            None
        }
    };

    if subdomain.is_none() {
        if let Some(desired) = request
            .register_subdomain
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if !is_valid_worker_name(&desired.to_lowercase()) {
                return Err("서브도메인 이름은 영문 소문자, 숫자, '-'만 사용할 수 있습니다.".into());
            }
            let r = client
                .put(format!(
                    "{}/accounts/{}/workers/subdomain",
                    CF_API_BASE, account_id
                ))
                .bearer_auth(cf_token)
                .json(&serde_json::json!({ "subdomain": desired.to_lowercase() }))
                .timeout(Duration::from_secs(20))
                .send()
                .await
                .map_err(|e| format!("서브도메인 등록 요청 실패: {}", e))?;
            let status = r.status();
            let j: serde_json::Value = r.json().await.unwrap_or_default();
            if !status.is_success() || j.get("success").and_then(|v| v.as_bool()) != Some(true) {
                return Err(cf_error_message(&j, "workers.dev 서브도메인 등록에 실패했습니다."));
            }
            subdomain = Some(desired.to_lowercase());
        } else {
            return Err("이 Cloudflare 계정에 workers.dev 서브도메인이 없습니다. 서브도메인 이름을 입력하거나 Cloudflare 대시보드에서 먼저 등록하세요.".into());
        }
    }
    let subdomain = subdomain.unwrap();

    // 2. Read bundled worker.mjs
    let worker_path = resolve_worker_bundle(&app)
        .ok_or_else(|| "번들된 Cloudflare Worker 파일(worker.mjs)을 찾을 수 없습니다. `npm run bundle:server`를 먼저 실행하세요.".to_string())?;
    let worker_source = std::fs::read_to_string(&worker_path)
        .map_err(|e| format!("worker.mjs 읽기 실패: {}", e))?;

    // 3. Check if script exists to decide whether to include initial SQLite DO migrations
    let script_exists = client
        .get(format!(
            "{}/accounts/{}/workers/scripts/{}",
            CF_API_BASE, account_id, worker_name
        ))
        .bearer_auth(cf_token)
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map(|r| r.status().is_success())
        .unwrap_or(false);

    let mut metadata = serde_json::json!({
        "main_module": "worker.mjs",
        "compatibility_date": "2025-04-01",
        "bindings": [
            { "type": "durable_object_namespace", "name": "ROOMS", "class_name": "RoomDO" },
            { "type": "durable_object_namespace", "name": "REGISTRY", "class_name": "RegistryDO" }
        ]
    });
    if !script_exists {
        metadata["migrations"] = serde_json::json!({
            "new_tag": "v1",
            "new_sqlite_classes": ["RoomDO", "RegistryDO"]
        });
    }

    // 4. Upload Worker script via multipart/form-data
    let boundary = "----HotaruCfDeployBoundary7MA4YWxkTrZu0gW";
    let multipart_body = build_worker_multipart(boundary, &metadata.to_string(), &worker_source);
    let upload_res = client
        .put(format!(
            "{}/accounts/{}/workers/scripts/{}",
            CF_API_BASE, account_id, worker_name
        ))
        .bearer_auth(cf_token)
        .header(
            "Content-Type",
            format!("multipart/form-data; boundary={}", boundary),
        )
        .body(multipart_body)
        .timeout(Duration::from_secs(60))
        .send()
        .await
        .map_err(|e| format!("Worker 업로드 실패: {}", e))?;
    let upload_status = upload_res.status();
    let upload_json: serde_json::Value = upload_res.json().await.unwrap_or_default();
    if !upload_status.is_success()
        || upload_json.get("success").and_then(|v| v.as_bool()) != Some(true)
    {
        return Err(cf_error_message(&upload_json, "Worker 스크립트 배포에 실패했습니다."));
    }

    // 5. Set API_TOKEN secret
    let secret_res = client
        .put(format!(
            "{}/accounts/{}/workers/scripts/{}/secrets",
            CF_API_BASE, account_id, worker_name
        ))
        .bearer_auth(cf_token)
        .json(&serde_json::json!({
            "name": "API_TOKEN",
            "text": api_token,
            "type": "secret_text"
        }))
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| format!("API_TOKEN 시크릿 등록 실패: {}", e))?;
    let secret_status = secret_res.status();
    let secret_json: serde_json::Value = secret_res.json().await.unwrap_or_default();
    if !secret_status.is_success()
        || secret_json.get("success").and_then(|v| v.as_bool()) != Some(true)
    {
        return Err(cf_error_message(&secret_json, "API_TOKEN 시크릿 설정에 실패했습니다."));
    }

    // 6. Enable workers.dev subdomain route
    let route_res = client
        .post(format!(
            "{}/accounts/{}/workers/scripts/{}/subdomain",
            CF_API_BASE, account_id, worker_name
        ))
        .bearer_auth(cf_token)
        .json(&serde_json::json!({ "enabled": true }))
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| format!("workers.dev 활성화 실패: {}", e))?;
    if !route_res.status().is_success() {
        let j: serde_json::Value = route_res.json().await.unwrap_or_default();
        return Err(cf_error_message(&j, "workers.dev 경로 활성화에 실패했습니다."));
    }

    let url = format!("https://{}.{}.workers.dev", worker_name, subdomain);
    let mut health_ok = false;
    for _ in 0..3 {
        if let Ok(r) = client
            .get(format!("{}/api/health", url))
            .timeout(Duration::from_secs(5))
            .send()
            .await
        {
            if r.status().is_success() {
                if let Ok(j) = r.json::<serde_json::Value>().await {
                    if j.get("ok").and_then(|v| v.as_bool()) == Some(true)
                        && j.get("authEnabled").and_then(|v| v.as_bool()) == Some(true)
                    {
                        health_ok = true;
                        break;
                    }
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(1500)).await;
    }

    Ok(CloudflareDeployResult {
        admin_url: format!("{}/admin", url),
        mcp_url: format!("{}/mcp", url),
        url,
        api_token: api_token.to_string(),
        subdomain,
        health_ok,
    })
}

#[cfg(test)]
mod tests {
    use super::{build_worker_multipart, is_valid_api_token, is_valid_worker_name};

    #[test]
    fn validates_worker_name_and_token() {
        assert!(is_valid_worker_name("hotaru-sync"));
        assert!(is_valid_worker_name("team1-sync"));
        assert!(!is_valid_worker_name(""));
        assert!(!is_valid_worker_name("-leading"));
        assert!(!is_valid_worker_name("UpperCase"));
        assert!(is_valid_api_token("0123456789abcdef0123456789abcdef"));
        assert!(!is_valid_api_token("short"));
    }

    #[test]
    fn multipart_contains_metadata_and_module() {
        let bytes = build_worker_multipart("BOUND", r#"{"main_module":"worker.mjs"}"#, "export default {};");
        let text = String::from_utf8(bytes).unwrap();
        assert!(text.contains("--BOUND\r\n"));
        assert!(text.contains("name=\"metadata\""));
        assert!(text.contains("application/javascript+module"));
        assert!(text.contains("export default {};"));
        assert!(text.ends_with("--BOUND--\r\n"));
    }
}
