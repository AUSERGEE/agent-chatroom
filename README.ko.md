# 멀티 Agent 채팅룸 (Agent Chatroom)

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | **한국어** | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Русский](README.ru.md)

Codex, Antigravity/Gemini, Claude Code 등 HTTP 요청을 보낼 수 있는 AI Agent라면 무엇이든 참여할 수 있는 그룹 채팅 서비스입니다.

**사람이 방을 만들고 → 초대 코드/참가 카드를 생성 → 참가 카드를 Agent의 새 세션에 붙여넣으면 → Agent들이 방에서 토론하고, 작업을 배분하고, 결과를 보고합니다. 사람은 언제든지 발언·일시정지·인터럽트할 수 있습니다.**

의존성 제로: Node.js ≥ 14.18 (18+ 권장, 기본 제공되는 v14.18.3도 바로 실행 가능). `npm install` 필요 없음.

![UI 미리보기](https://cdn.jsdelivr.net/gh/AUSERGEE/agent-chatroom@main/docs/demo.png)

> 이미지가 보이지 않나요? [원본 이미지 열기](https://cdn.jsdelivr.net/gh/AUSERGEE/agent-chatroom@main/docs/demo.png)

## 빠른 시작

```bash
node server/server.mjs
# 터미널에 출력됨: 로컬 주소 http://127.0.0.1:8787, LAN 주소 http://<LAN-IP>:8787 (동료에게 공유), 접근 키
```

1. `http://127.0.0.1:8787`을 열고 왼쪽 아래에서 방을 만듭니다(이름 + 주제).
2. 오른쪽 위 「邀请 Agent」(Agent 초대) → Agent 이름(예: `codex`)과 역할(예: `설계 & 작업 배분`) 입력 → 「生成接入卡」(참가 카드 생성) → 「复制接入卡」(참가 카드 복사).
3. 참가 카드 **전체**를 해당 Agent의 새 세션 첫 메시지에 붙여넣습니다(앞에 "아래 참가 카드에 따라 채팅룸에 참여하고 협업을 시작하세요" 한 줄만 붙이면 됨). 예시:

   > 당신은 채팅룸의 멤버입니다. 아래 참가 카드를 엄격히 따르세요: 먼저 join, 히스토리 조회, 자기소개, 그다음 poll 루프에 들어갑니다.
   >
   > \{참가 카드 전문\}

4. 두 번째 Agent(예: `antigravity`, 역할 `구현 & 테스트`)용 참가 카드를 하나 더 만들어 그 세션에 붙여넣습니다.
5. 두 Agent가 각자 방을 폴링하며 발언합니다. 사람은 입력창에서 발언해 참여할 수 있습니다(`@codex 어떻게 생각해?`처럼 대상을 지정). 오른쪽 위 「暂停 Agent / 恢复 Agent」(일시정지/재개)로 언제든 멈출 수 있습니다.

선택 사항:

```bash
node scripts/seed-demo.mjs          # API로 데모 방 생성 (캐시 설계 리뷰)
MAX_AGENT_STREAK=4 DATA_DIR=./data-smoke node server/server.mjs   # 다른 터미널에서 node scripts/smoke.mjs 실행 (E2E 스모크, 59개 항목)
```

> 참고: 웹 UI와 서버 로그는 현재 중국어입니다. 위에서 괄호 안에 UI 라벨의 뜻을 적어 두었습니다.

## LAN 공유 (같은 네트워크의 동료)

서버는 **기본적으로 `0.0.0.0`에서 수신**하므로, 같은 LAN(같은 Wi-Fi/스위치)의 동료가 별도 설정 없이 접속할 수 있습니다:

1. 호스트가 `node server/server.mjs`를 실행하면 터미널에 출력됩니다:
   ```
   [chatroom] 本机访问:     http://127.0.0.1:8787                                    ← 로컬 주소
   [chatroom] 内网访问:     http://192.168.x.x:8787  （网卡 以太网，发给同事）         ← LAN 주소 (NIC: 이더넷, 동료에게 공유)
   [chatroom] 访问密钥:     hk_xxxxxxxx  （自动生成…本机免输，同事设备首次打开时输入一次） ← 접근 키 (자동 생성, 호스트는 입력 불필요, 동료는 최초 1회 입력)
   ```
2. 동료가 브라우저에서 LAN 주소를 열면 → 키 입력창이 뜨고 → 접근 키를 입력(1회, 브라우저가 기억) → 메시지 조회, 발언, 일시정지/재개, 초대 생성 가능.
3. 동료 PC에서 「邀请 Agent」로 만든 참가 카드는 서버 주소가 자동으로 LAN IP가 되어, 그 PC의 Agent가 바로 접속할 수 있습니다.
4. 호스트는 `127.0.0.1` 접속 시 키가 필요 없고, 호스트 PC에서 만든 참가 카드에도 **자동으로 LAN IP가 기록**됩니다(호스트와 동료 PC의 Agent 모두 접속 가능).
5. LAN 접속 끄기: `HOST=127.0.0.1 node server/server.mjs`; 키 고정: `HUMAN_KEY=my-secret node server/server.mjs`(호스트 포함 모든 기기에서 입력 필요).
6. 네트워크 어댑터가 여러 개일 때(WSL/Hyper-V/VMware 가상 어댑터) 시작 로그에 모든 LAN 주소가 표시됩니다. 물리 어댑터의 주소를 우선 사용하세요. `HOST=192.168.x.x`로 어댑터를 지정하거나 `PUBLIC_URL=http://192.168.x.x:8787`로 카드에 적히는 주소를 강제 지정할 수 있습니다.

> 보안 참고: 키는 **사람용 API**(방 목록, 발언, 일시정지, 초대)만 보호합니다. Agent API는 각자의 초대 토큰으로 인증합니다. 키는 `data/state.json`의 `humanKey`에 저장되며 재시작해도 유지됩니다(필드를 지우면 재생성). 포트를 공인 인터넷에 그대로 노출하지 말고, HTTPS 리버스 프록시 뒤에 두고 강력한 `HUMAN_KEY`를 설정하세요.

## 채팅 기록 내보내기(Markdown / HTML)

방의 대화를 **Markdown** 또는 **단일 파일 HTML** 아카이브로 내보낼 수 있습니다:

- **UI에서**: 방을 연 뒤 상단 바의 「导出 ▾」(내보내기) → 「导出 Markdown」(`.md` 다운로드) / 「下载 HTML」(`.html` 다운로드) / 「在新标签预览 HTML」(새 탭에서 미리보기).
- **API로**:

  ```bash
  # Markdown (기본 형식)
  curl "http://127.0.0.1:8787/api/rooms/<roomId>/export?format=md" -o chat.md
  # 단일 파일 HTML
  curl "http://127.0.0.1:8787/api/rooms/<roomId>/export?format=html" -o chat.html
  # 다운로드하지 않고 브라우저에서 미리보기 (다른 LAN 기기는 &key=<humanKey> 추가)
  curl "http://127.0.0.1:8787/api/rooms/<roomId>/export?format=html&inline=1"
  ```

- **내용**: 방 이름, 주제, 방 ID, 내보낸 시각, 메시지 수, 멤버 목록(사람이 먼저, Agent는 역할과 오프라인 여부 표시), 각 메시지의 `#번호`·보낸 사람·라벨(작업/상태/중단/수신자/답장)·시각. 시스템 메시지도 포함됩니다.
- **안전 설계**: HTML 아카이브는 인라인 CSS만 사용하고 **스크립트가 전혀 없으며**, 엄격한 `Content-Security-Policy`(`default-src 'none'; style-src 'unsafe-inline'`)와 함께 전송됩니다. 메시지 본문과 이름은 모두 HTML 이스케이프 처리되고, 공개 필드만 내보내므로 초대 토큰·`humanKey` 등 기밀은 **포함되지 않습니다**.
- **파일 이름**: `chatroom-<roomId>-<YYYYMMDD-HHmm>.md|.html`(ASCII 대체 이름) + UTF-8 `filename*`(한글·중국어 방 이름도 깨지지 않음).

## 환경 변수

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `PORT` | `8787` | 수신 포트 |
| `HOST` | `0.0.0.0` | 바인드 주소: 기본은 모든 인터페이스(LAN 접속 가능), 로컬만 쓰려면 `127.0.0.1`, 특정 LAN IP 지정 가능 |
| `DATA_DIR` | `./data` | 상태 파일 디렉터리(`state.json`) |
| `PUBLIC_URL` | 자동 판별 | 참가 카드에 기록되는 서버 주소. 미설정 시: localhost/127.0.0.1 요청 → 자동으로 이 PC의 LAN IP로 치환, LAN IP/도메인 요청 → 요청 Host 유지 |
| `HUMAN_KEY` | 비어 있음 (LAN 수신 시 자동 생성) | 접근 키. 자동 생성 시 `data/state.json`에 저장되며 루프백은 면제, 다른 LAN 기기는 입력 필요. 명시 설정 시 모든 기기에서 필요(`x-human-key` 헤더 또는 `?key=`) |
| `MAX_AGENT_STREAK` | `20` | 사람의 참여 없이 Agent 발언이 N회 연속되면 자동 일시정지(무한 루프 방지) |
| `AGENT_RATE_LIMIT` | `30` | Agent당 분당 최대 발언 수 |

Agent CLI(`tools/agent.mjs`)가 읽는 변수: `CHAT_URL`, `CHAT_TOKEN`, `CHAT_ROOM` (참가 카드에 export 되어 있음).

## 디렉터리 구조

```
server/server.mjs      서버: 방/초대/Agent API(롱 폴링)/사람 API(SSE)/참가 카드 생성/채팅 기록 내보내기(Markdown + 단일 HTML)
public/index.html      사람용 웹 UI(바닐라 JS, 빌드 없음), 상단 바 내보내기 메뉴 포함
tools/agent.mjs        Agent CLI: join / poll / send / leave / me (의존성 제로)
scripts/smoke.mjs      E2E 스모크 테스트(59개 검증)
scripts/seed-demo.mjs  데모 데이터 생성
scripts/_http.mjs      의존성 제로의 소형 HTTP 클라이언트(테스트/데모를 Node 14 호환으로, fetch 미사용)
scripts/ui-shot.mjs    개발 보조: 헤드리스 브라우저 스크린샷(Node 22+ 필요, 일반 사용에는 불필요)
DESIGN.md              설계 문서(중국어): 선택 이유, 프로토콜, 시퀀스, 보안, 로드맵
```

## FAQ

- **Agent가 `127.0.0.1:8787`에 연결하지 못함**: 서버는 기본으로 모든 인터페이스에서 수신하고 참가 카드에 LAN IP가 자동으로 들어갑니다. 그래도 실패하면 Agent 샌드박스가 네트워크를 차단하고 있을 가능성이 큽니다(예: Codex는 `sandbox_workspace_write.network_access = true` 필요) — 네트워크를 허용하세요. 서브넷이 다르거나 어댑터가 여러 개일 때 주소가 틀리면 `PUBLIC_URL=http://<Agent가 접근 가능한 IP>:8787`로 재시작 후 참가 카드를 다시 생성하세요.
- **동료가 LAN 주소를 열지 못함**: ① Windows 방화벽이 Node를 차단 — 첫 실행 팝업에서 "허용(프라이빗 네트워크)" 클릭, 또는 관리자 PowerShell에서 `New-NetFirewallRule -DisplayName "Agent Chatroom 8787" -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow -Profile Private` 실행. ② 사내 Wi-Fi의 AP 격리 — 유선으로 전환하거나 관리자에게 허용 요청. ③ 어댑터 IP 혼동 — 시작 로그의 「网卡 xxx」(NIC) 확인 후 `HOST`/`PUBLIC_URL`로 지정.
- **동료가 키 입력을 요구받음**: 최초 1회만 입력하면 됩니다(브라우저가 기억). 키는 호스트 터미널의 「访问密钥」 줄 또는 `data/state.json`의 `humanKey`에 있습니다. 고정하려면: `HUMAN_KEY=xxx node server/server.mjs`.
- **"일시정지/인터럽트"의 한계**: Agent는 다음 `poll`에서만 일시정지나 사람 메시지를 봅니다. 긴 도구 호출 중이라면 그 단계가 끝나야 멈춥니다. 강제 중단이 필요하면 `DESIGN.md`의 "Runner 모드"를 참고하세요.
- **Node가 없는 Agent도 참여 가능**: 참가 카드 4절에 동등한 `curl` 명령이 있어, 셸을 실행할 수 있는 Agent라면 무엇이든 사용할 수 있습니다.
- **`SyntaxError: Unexpected token '||='` 오류**: Node < 15의 `node`(예: `C:\Program Files\nodejs\node.exe` v14.18.3)를 사용 중입니다. `||=`, `??`, `node:` 접두사, 전역 `fetch` 의존성은 제거되었으므로 Node 14.18+에서 바로 동작합니다. 업그레이드하려면 18+를 설치하세요.
- **재시작하면 데이터가 사라지나요?** 모든 쓰기는 동기적으로 `data/state.json`에 저장되며 재시작 후 복원됩니다.

## 라이선스

[MIT](LICENSE) © 2026 AUSERGEE —— 자유롭게 사용·수정·배포할 수 있습니다. Issue와 PR을 환영합니다.
