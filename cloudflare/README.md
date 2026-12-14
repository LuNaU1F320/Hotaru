# Hotaru Sync (Cloudflare)

호스트 PC 없이 팀이 접속하는 Sync 서버입니다. 프로젝트 하나가 Durable Object 하나이며 무료 플랜으로 동작합니다.

## 배포 (한 번만)

```powershell
cd cloudflare
npm install
npx wrangler login
npx wrangler secret put API_TOKEN
npx wrangler deploy
```

- `API_TOKEN`에는 길고 무작위인 문자열을 넣으세요. 예: `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`
- 배포가 끝나면 `https://hotaru-sync.<계정>.workers.dev` 주소가 나옵니다.
- 앱의 **서버 접속**에 이 주소와 토큰을 입력합니다. 이후 초대 링크는 프로젝트 설정에서 복사합니다.

## 제공하는 기능

- 프로젝트별 실시간 동기화 (WebSocket), 접속 중 표시
- 프로젝트 목록, 서버에서 프로젝트 삭제
- 토큰 인증 (토큰이 없으면 모든 요청을 거절)

디스코드 알림, MCP, 서버 쪽 GitHub/Notion 동기화는 이 서버에 없습니다.

## 로컬 확인

```powershell
npm run test:e2e
```
