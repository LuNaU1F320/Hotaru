# Hotaru Cloudflare 서버 설치 가이드

호스트 PC가 꺼져 있어도 팀원이 접속할 수 있는 서버를 Cloudflare에 만듭니다. **서버를 만드는 사람(호스트) 한 명만** 이 가이드를 따라 하면 됩니다. 팀원은 아무것도 설치하지 않습니다.

- 비용: 무료 플랜으로 충분합니다. 카드 등록이 필요 없습니다.
- 걸리는 시간: 처음이면 15분 정도
- 이 서버로 되는 것: 실시간 동기화, 접속 중 표시, 프로젝트 목록, 서버에서 프로젝트 삭제
- 아직 안 되는 것: 디스코드 알림, MCP, 서버 쪽 GitHub/Notion 동기화 (필요하면 이 PC의 내장 서버를 쓰세요)

## 0. 준비물

1. **Node.js**: 터미널에서 `node --version`을 입력해 숫자가 나오면 설치된 것입니다. 안 나오면 https://nodejs.org 에서 LTS 버전을 설치하세요.
2. **Cloudflare 계정**: https://dash.cloudflare.com/sign-up 에서 이메일과 비밀번호로 가입하고, 메일로 온 인증을 마칩니다.
3. 이 저장소(Hotaru)를 PC에 받아 둔 상태

## 1. 서브도메인 등록 (처음 한 번)

Cloudflare 계정에는 `이름.workers.dev` 주소가 필요한데, 대시보드에서 한 번 열어야 만들어집니다. 이 단계를 건너뛰면 마지막 배포에서 `You need a workers.dev subdomain` 오류가 납니다.

1. https://dash.cloudflare.com 에 로그인합니다.
2. 왼쪽 메뉴에서 **Workers & Pages**를 엽니다.
3. 서브도메인 이름을 정하라고 하면 원하는 이름(영문 소문자, 숫자, `-`)을 입력하고 등록합니다. 이 이름이 서버 주소에 들어갑니다.

## 2. 터미널을 올바른 폴더에서 열기

관리자 권한 터미널이나 `C:\WINDOWS\system32`에서 열면 안 됩니다. 일반 PowerShell을 열고 아래를 입력하세요. 경로는 Hotaru를 받아 둔 위치로 바꿉니다.

```powershell
cd F:\workspace\Hotaru\cloudflare
```

폴더 안에서 `dir`을 입력했을 때 `wrangler.toml`과 `package.json`이 보이면 맞는 위치입니다.

## 3. 설치와 로그인

```powershell
npm install
```

```powershell
npx wrangler login
```

브라우저가 열리면 Cloudflare 계정으로 로그인하고 **허용(Allow)** 을 누릅니다. 터미널에 `Successfully logged in.`이 나오면 성공입니다.

## 4. 접속 토큰 정하기

토큰은 팀원이 서버에 들어올 때 쓰는 비밀번호입니다. 길고 무작위일수록 안전합니다. 아래 명령으로 만드세요.

```powershell
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

출력된 48자리 문자열을 **메모장이나 비밀번호 관리자에 바로 저장**하세요. Cloudflare는 등록한 토큰을 다시 보여 주지 않습니다. 잃어버리면 새로 정해서 덮어써야 합니다.

## 5. 토큰 등록과 배포

```powershell
npx wrangler secret put API_TOKEN
```

`Enter a secret value:`가 나오면 4번에서 만든 문자열을 붙여넣고 Enter를 누릅니다. 붙여넣은 글자는 화면에 보이지 않을 수 있습니다.

처음에는 `There doesn't seem to be a Worker called "hotaru-sync". Do you want to create a new Worker...`라고 묻습니다. `y`를 입력하세요. `Success! Uploaded secret API_TOKEN`이 나오면 성공입니다.

```powershell
npx wrangler deploy
```

끝에 아래처럼 주소가 나오면 배포 성공입니다. **이 주소를 복사해 두세요.**

```
https://hotaru-sync.<서브도메인>.workers.dev
```

## 6. 서버가 켜졌는지 확인

브라우저에서 위 주소 뒤에 `/api/health`를 붙여 엽니다.

```
https://hotaru-sync.<서브도메인>.workers.dev/api/health
```

`{"ok":true,"service":"Hotaru Sync (Cloudflare)","authEnabled":true}`가 보이면 정상입니다. `authEnabled`가 `true`이면 토큰도 등록된 것입니다. 방금 만든 서브도메인은 주소가 열리기까지 몇 분 걸릴 수 있으니, 안 열리면 5분 뒤 다시 시도하세요.

## 7. 앱에서 접속하고 팀원 초대하기

**호스트**

1. Hotaru 허브에서 **서버 접속**을 누릅니다.
2. 서버 주소에 5번의 주소(`https://hotaru-sync....workers.dev`), API Token에 4번의 토큰을 넣고 **접속**을 누릅니다.
3. 공유할 프로젝트를 열고 **프로젝트 설정 > 서버 연결**에서 서버를 방금 추가한 서버로 바꿉니다.
4. 같은 화면의 **초대 링크 복사 (토큰 포함)** 를 눌러 팀원에게 보냅니다.

**팀원**

1. Hotaru 앱을 설치하고 프로필을 만듭니다.
2. 허브의 **서버 접속**을 누르고 **초대 링크** 칸에 받은 링크를 붙여넣은 뒤 **접속**을 누릅니다.

## 막혔을 때

| 증상 | 원인과 해결 |
|---|---|
| `cd`가 안 되고 `system32` 경로가 보임 | 2번처럼 올바른 폴더로 이동한 뒤 다시 실행하세요. |
| `Required Worker name missing` 또는 `Could not detect a directory containing static files` | 폴더가 틀렸습니다. `cloudflare` 폴더 안인지 확인하세요. |
| `You need a workers.dev subdomain` | 1번 서브도메인 등록을 먼저 하세요. |
| 대시보드에 `hotaru-sync`가 있는데 `No active routes` | 토큰 등록만 된 빈 상태입니다. `npx wrangler deploy`를 실행하세요. |
| 주소가 열리지 않고 SSL/TLS 오류 | 새 서브도메인은 몇 분 걸립니다. 5분 뒤 다시 열어 보세요. |
| 앱에서 `API Token이 서버와 일치하지 않습니다` | 토큰이 다릅니다. 5번의 `secret put`을 다시 실행해 새 값을 넣고, 앱에도 같은 값을 넣으세요. 바꾼 뒤에는 이미 접속한 팀원도 새 토큰으로 다시 접속해야 합니다. |
| 토큰을 잊어버림 | Cloudflare에서는 볼 수 없습니다. 4번으로 새로 만들어 5번의 `secret put`으로 덮어쓰세요. |

## 알아둘 점

- **한도:** 무료 플랜은 하루 요청 10만 건입니다. 작은 팀에는 충분하고, 넘으면 그날은 요청이 실패하다가 UTC 자정(한국 시간 오전 9시)에 초기화됩니다. 요금이 자동으로 청구되지는 않습니다.
- **보안:** 토큰을 아는 사람은 누구나 서버의 프로젝트를 읽고 지울 수 있습니다. 팀원에게만 전달하세요. 이 서버는 접속 실패를 반복해도 막는 제한이 없으니 토큰을 짧게 만들지 마세요.
- **삭제:** 앱의 **서버에서 삭제**는 프로젝트 하나를 서버에서 지웁니다. 서버 전체를 없애려면 Cloudflare 대시보드의 Workers & Pages에서 `hotaru-sync`를 삭제하세요.
- **업데이트:** Hotaru를 새 버전으로 받은 뒤 `cloudflare` 폴더에서 `npx wrangler deploy`를 다시 실행하면 서버가 갱신됩니다. 데이터와 토큰은 유지됩니다.

## 후속 작업 (아직 없는 것)

### 디스코드 알림

- 이 서버에는 디스코드 기능이 없습니다. 지금은 디스코드가 필요한 프로젝트만 이 PC의 내장 서버에 연결해야 합니다.
- 옮길 항목: 웹훅 주소 저장(서버에만 보관), 등록·수정·블로커 알림 전송, 수정 알림 묶기, 태스크별 알림 설정, 연결 테스트
- 먼저 정할 것: 설정 권한. 토큰 하나로 팀원 누구나 웹훅을 바꿀 수 있게 할지, 관리자 토큰(`ADMIN_TOKEN`)을 따로 둘지
- 함께 검토: MCP와 서버 쪽 GitHub/Notion 동기화. 서버에 토큰을 저장해야 하므로 권한 구분이 필요합니다.

### 원클릭 설치

지금은 터미널에서 명령을 하나씩 복사해 실행해야 합니다. 아래 순서로 줄입니다.

- **A. 설치 마법사:** `npm run cloudflare:setup` 한 줄로 로그인, 토큰 생성과 등록, 배포, 접속 확인까지 이어서 실행합니다. 서브도메인이 없을 때와 폴더가 틀렸을 때를 스크립트가 안내합니다. 터미널은 필요합니다.
- **B. Deploy to Cloudflare 버튼:** 브라우저에서 저장소를 복제해 배포합니다. 서버 코드가 저장소 바깥 폴더의 파일(`server/milestone-ydoc.mjs`)을 불러오므로 `cloudflare/` 안으로 옮겨야 하고, 동작은 직접 눌러 확인해야 합니다.
- **C. 앱에서 직접 배포:** 앱에 Cloudflare API 토큰(Workers 편집 권한)을 넣으면 앱이 서버 코드를 올리고 서브도메인과 접속 토큰까지 설정합니다. 가장 편하지만 데스크톱 앱(Rust) 쪽 작업이 필요하고, 계정 권한을 가진 토큰을 앱이 다루는 보안 부담이 있습니다. 쓰고 나면 지우도록 만들 수 있습니다.
- 앱의 Cloudflare 서버 카드에는 명령 5줄 대신 한 줄과 복사 버튼만 둡니다.

### 서버와 프로젝트 삭제

- **삭제 권한 분리:** 지금은 토큰이 있는 팀원 누구나 서버에서 프로젝트를 삭제할 수 있습니다. 관리자 토큰으로만 삭제하도록 나눌지 정해야 합니다.
- **연결 안 함 선택지:** 프로젝트의 서버 선택에 "연결 안 함 (이 PC에서만)"이 없습니다. 지금은 서버를 끌 수 없고 다른 서버로 바꾸는 것만 됩니다.
- **서버 목록에서 삭제:** 앱의 서버 접속 목록에서 저장된 서버를 지우는 버튼이 없습니다.
- **서버 이동 후 정리:** 프로젝트를 다른 서버로 옮기면 이전 서버의 데이터가 남습니다. 옮길 때 이전 서버에서 지울지 묻는 단계가 없습니다.
- **웹 관리 화면:** Cloudflare 대시보드에서는 프로젝트 목록을 볼 수 없습니다. 프로젝트를 웹에서 보고 지우는 관리 페이지가 필요할 수 있습니다.
- **접속 실패 제한:** 토큰을 반복해서 틀려도 막는 제한이 없습니다.

## 개발자용: 로컬에서 확인

배포 전에 PC에서 같은 서버를 띄워 볼 수 있습니다.

```powershell
npx wrangler dev --local --var API_TOKEN:test-token-1234567890
```

자동 점검은 `npm run test:e2e`입니다.
