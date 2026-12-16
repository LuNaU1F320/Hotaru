# Hotaru Cloudflare 서버 설치 가이드

호스트 PC가 꺼져 있어도 팀원이 접속할 수 있는 서버를 Cloudflare에 만듭니다. **서버를 만드는 사람(호스트) 한 명만** 이 가이드를 따라 하면 됩니다. 팀원은 아무것도 설치하지 않습니다.

- 비용: 무료 플랜으로 충분합니다. 카드 등록이 필요 없습니다.
- 지원 기능: 실시간 동기화, 접속 중 표시, 프로젝트 목록·삭제, **모바일 웹앱(`/`, `/app`)**, **디스코드 알림**(수정 알림 묶기·태스크별 설정), **MCP(`/mcp`)**, **서버 쪽 GitHub/Notion 동기화**, **웹 관리 화면(`/admin`)**

---

## 설치 방법 선택 (3가지 중 택 1)

### 방법 1: Hotaru 데스크톱 앱에서 바로 배포 (가장 쉬움)

터미널 없이 앱 안에서 바로 배포할 수 있습니다.

1. Hotaru 앱의 **연동 > Sync & MCP > Cloudflare 서버** 카드에서 **1. Cloudflare 토큰 만들기 (권한 자동 입력)** 버튼을 누릅니다.
2. 열린 Cloudflare 브라우저 화면에서 **Continue to summary → Create Token → 복사**를 누릅니다.
3. 앱으로 돌아와 **2. 클립보드 붙여넣기 & 확인 → Cloudflare에 바로 배포**를 누릅니다.
4. 배포가 끝나면 표시되는 **API Token**을 저장하고 **저장된 서버 목록에 바로 추가**를 누릅니다.
   - 입력한 Cloudflare API 토큰은 저장되지 않고 배포 직후 즉시 폐기됩니다.

### 방법 2: 터미널 원클릭 설치 마법사 (한 줄 실행)

Node.js가 설치되어 있다면 Hotaru 저장소 폴더에서 아래 명령 한 줄로 로그인, 토큰 생성·등록, 배포, 상태 확인까지 한 번에 진행합니다.

```powershell
npm run cloudflare:setup
```

### 방법 3: 브라우저에서 Deploy to Cloudflare 버튼

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/LuNaU1F320/Hotaru/tree/main/cloudflare)

1. 위 버튼을 눌러 Cloudflare 계정으로 저장소를 복제·배포합니다.
2. 배포 완료 후 Cloudflare 대시보드 > **Workers & Pages > `hotaru-sync` > Settings > Variables and Secrets**에서 `API_TOKEN` 시크릿(48자리 무작위 문자열 권장)을 추가합니다.

---

## 수동 설치 (단계별 직접 실행)

마법사 대신 직접 실행하려면 `cloudflare` 폴더에서 아래 순서로 진행합니다.

1. https://dash.cloudflare.com > **Workers & Pages**에서 `workers.dev` 서브도메인을 등록합니다(최초 1회).
2. 일반 PowerShell에서 `cloudflare` 폴더로 이동합니다.
3. 패키지 설치 및 로그인:
   ```powershell
   npm install
   npx wrangler login
   ```
4. 접속 토큰 생성 후 등록 및 배포:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
   npx wrangler secret put API_TOKEN
   npx wrangler deploy
   ```
5. 브라우저에서 `https://hotaru-sync.<서브도메인>.workers.dev/api/health`를 열어 `{"ok":true,"service":"Hotaru Sync (Cloudflare)","authEnabled":true,"mcpEndpoint":"/mcp"}`가 나오는지 확인합니다.

---

## 앱에서 접속하고 팀원 초대하기

**호스트**

1. Hotaru 허브에서 **서버 접속**을 누르고 서버 주소와 API Token을 입력합니다.
2. 공유할 프로젝트를 열고 **프로젝트 설정 > 서버 연결**에서 방금 추가한 서버로 변경합니다.
   - 다른 원격 서버에서 옮길 때는 이전 서버 데이터를 함께 삭제할지 선택할 수 있습니다.
   - 서버 동기화를 끄고 이 PC에서만 쓰려면 **연결 안 함 (이 PC에서만)**을 선택하세요.
3. 같은 화면의 **초대 링크 복사 (토큰 포함)**를 눌러 팀원에게 보냅니다.

**팀원**

1. Hotaru 앱을 설치하고 프로필을 만듭니다.
2. 허브의 **서버 접속**을 누르고 **초대 링크** 칸에 받은 링크를 붙여넣은 뒤 **접속**을 누릅니다.

---

## 웹 관리 화면, 디스코드 알림, MCP, GitHub/Notion

- **모바일 웹앱 (`/`, `/app`):** 스마트폰 브라우저에서 `https://<워커이름>.<서브도메인>.workers.dev/`에 접속해 `API_TOKEN`(또는 `hotaru://join?...` 초대 링크)을 입력하면 프로젝트 목록, KPI 요약, 간트(구분선 포함)·칸반·목록 조회와 마일스톤·서브태스크·블로커·구분선 수정을 바로 사용할 수 있습니다.
  - **홈 화면에 추가 (PWA):** iOS Safari(공유 → 홈 화면에 추가) / Android Chrome(메뉴 `⋮` → 홈 화면에 추가 또는 앱 설치)로 앱처럼 실행할 수 있습니다.
  - **커스텀 도메인 (선택):** Cloudflare 대시보드 > **Workers & Pages > 대상 Worker > Settings > Domains & Routes**에서 보유한 도메인을 연결하면 SSL과 함께 바로 사용할 수 있습니다.
- **웹 관리 화면 (`/admin`):** 브라우저에서 `https://hotaru-sync.<서브도메인>.workers.dev/admin`에 접속해 API Token을 입력하면 서버에 저장된 프로젝트 목록, 디스코드 활성화 상태를 확인하고 프로젝트를 영구 삭제할 수 있습니다.
- **디스코드 알림:** 프로젝트 설정 > **디스코드 알림**에서 웹훅 주소 저장, 연결 테스트, 등록·수정(자동 묶기)·블로커 알림과 태스크별 알림 설정을 바로 사용할 수 있습니다. 웹훅 주소는 서버의 해당 프로젝트 저장소에만 보관되며 프로젝트 삭제 시 함께 지워집니다.
- **MCP (`/mcp`):** Streamable HTTP 엔드포인트(`https://hotaru-sync.<서브도메인>.workers.dev/mcp`)에 `Authorization: Bearer <API_TOKEN>`과 `X-Hotaru-Room: <방 이름>` 헤더를 보내면 13개 MCP 도구와 2개 리소스를 사용할 수 있습니다. (단, 원격 서버 특성상 `link_plan_doc`은 인라인 `body` 전달만 지원합니다.)
- **서버 쪽 GitHub/Notion 동기화:** 보안상 GitHub/Notion 토큰은 원격 서버에 자동 전송되지 않습니다. 서버 쪽 동기화나 MCP에서 `sync_github` / `sync_notion`을 쓰려면 **프로젝트 설정 > 서버 연결**에서 **이 서버에 GitHub/Notion 토큰 저장**을 명시적으로 실행하세요.

---

## 막혔을 때

| 증상 | 원인과 해결 |
|---|---|
| `Required Worker name missing` | 폴더가 틀렸습니다. 저장소 루트에서 `npm run cloudflare:setup`을 실행하거나 `cloudflare` 폴더 안에서 `wrangler`를 실행하세요. |
| `You need a workers.dev subdomain` | Cloudflare 대시보드 > Workers & Pages에서 서브도메인을 먼저 등록하세요. |
| 주소가 열리지 않고 SSL/TLS 오류 | 새 서브도메인은 활성화까지 최대 5분 걸릴 수 있습니다. 잠시 후 다시 열어 보세요. |
| 앱에서 `API Token이 서버와 일치하지 않습니다` | `npx wrangler secret put API_TOKEN`으로 새 토큰을 덮어쓰고 앱에도 같은 값을 넣으세요. |

## 알아둘 점

- **한도:** 무료 플랜은 하루 요청 10만 건입니다. 넘으면 UTC 자정(한국 시간 오전 9시)에 초기화되며 자동 과금되지 않습니다.
- **권한 모델:** 단일 `API_TOKEN`으로 동작합니다. 토큰을 아는 팀원은 동기화, 디스코드 설정, 프로젝트 삭제를 모두 수행할 수 있으므로 팀원에게만 안전하게 전달하세요.
- **업데이트:** Hotaru를 새 버전으로 받은 뒤 `npm run cloudflare:setup` 또는 `cloudflare` 폴더에서 `npx wrangler deploy`를 다시 실행하면 데이터와 토큰을 유지한 채 서버가 갱신됩니다. 기본 이름(`hotaru-sync`)이 아닌 다른 이름으로 배포한 경우 `npx wrangler deploy --name <워커이름>`을 사용하세요.

---

## 개발자용: 로컬 검증

공통 모듈 동기화 확인 및 로컬 E2E 테스트:

```powershell
node scripts/sync-cloudflare-shared.mjs --check
cd cloudflare
npm run test:e2e
```
