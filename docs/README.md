# 팀 저장소 사용법

이 저장소는 FDE톤 팀(한상호, 신기성)의 작업 폴더다. 두 사람의 Claude가 같은 규칙·스킬·노션 연결로 일하게 한다.

## 새 노트북 설정 (5분)

필요한 것: Node.js 22 이상, git, Claude Code.

1. 저장소를 받는다.

   ```bash
   git clone https://github.com/bbbang105/fdethon-team.git
   cd fdethon-team
   ```

2. 팀 코드를 넣고 점검한다. 팀 코드는 `.env.team`에 들어 있다. 복사만 한다.

   ```bash
   cp .env.team .env              # Claude Code를 먼저 열었으면 훅이 이미 만들었다
   node ready.mjs                 # 전부 [됨] 이면 끝
   ```

3. **이 폴더에서** Claude Code를 연다. 처음 열면 훅과 MCP를 믿을지 묻는다. 허용한다.

   ```bash
   claude
   ```

4. 확인한다. Claude에게 "노션 한눈에 읽고 내일 몇 시 시작인지 말해줘"라고 묻는다. 시각을 답하면 설정이 끝난 것이다.

노션 토큰은 넣을 필요가 없다. `.mcp.json`에 들어 있다(2026-12-04 한상호 결정. 저장소가 private이고 토큰은 `FDE 해커톤` 페이지에만 닿는다). 전에 만든 `.mcp.env`가 있으면 지워도 된다.

Cerebrate 앱처럼 세션마다 git worktree를 따로 만드는 도구에서도 그대로 된다. 훅이 worktree에서도 받아 오고 `.env`를 만든다. 다만 gitignore된 파일(`local/`, 데이터 파일)은 worktree마다 따로 있고 대화가 끝나면 지워진다. 받은 데이터를 오래 두고 쓸 빌드 세션은 worktree 없이 여는 편이 안전하다(Cerebrate는 `cerebrate user-session start <이름> --workspace <이 폴더> --no-worktree`).

## 어디에 무엇이 있나

| 찾는 것 | 위치 |
|---|---|
| 행사 정보, 회의록, 결정, 자료, 디스코드 대화 | 노션 `FDE 해커톤` (Claude에게 "노션 보고"라고 하면 된다) |
| Claude가 따르는 규칙 | [CLAUDE.md](../CLAUDE.md) |
| 팀 스킬과 새 스킬 넣는 법 | [.claude/skills/README.md](../.claude/skills/README.md) |
| 주최 측 사전 준비 안내 원문 | [README.md](../README.md) |
| 대회 서버 주소·팀 코드 | `.env.team` (git에 있다). 키트와 `ready.mjs`는 그 복사본 `.env`를 읽는다 (git에 없다) |
| 노션 토큰 | `.mcp.json` (git에 있다) |
| 대회 중 받은 자료(의뢰서, 녹음, 메모) | 노션·디스코드에 올려서 쓴다. 작업 폴더에 받은 파일은 `local/` (git에 없다) |

## 서로 맞추는 방식

`올리는 사람: 고친다 → 커밋 → push` → `GitHub fdethon-team` → `받는 사람: 훅이 자동으로 받는다`

- 받기는 자동이다. `.claude/hooks/git-sync.mjs`가 세션 시작과 프롬프트마다 돈다. 2분에 한 번만 GitHub을 확인한다.
- 올리기는 자동이 아니다. 명령은 `git push origin HEAD:main`이다. Claude가 하네스 파일(`CLAUDE.md`, `.claude/`, `docs/`, `tools/`)을 고치면 바로 커밋하고 push한다(`CLAUDE.md` 규칙).
- 훅은 안전한 경우에만 받는다. 고치던 파일과 겹치거나 충돌하면 받지 않고 화면에 `[git-sync]` 한 줄로 알린다. 그때는 커밋한 뒤 `git pull --rebase`를 한다.
- 훅을 끄려면 `.claude/settings.local.json`에 `{ "env": { "FDE_GIT_SYNC": "off" } }`를 넣는다.
- 훅 점검: `node --test .claude/hooks/`

## 막힐 때

| 증상 | 할 일 |
|---|---|
| Claude가 노션을 못 읽는다 | Claude Code에서 `/mcp`로 `notion-fdethon` 상태를 보고 다시 연결한다. 안 되면 `git pull` 뒤 Claude Code를 다시 연다 |
| `.env`가 없다고 나온다 | `cp .env.team .env`. `.env.team`도 없으면 `git pull origin main`을 먼저 한다 |
| 스킬·훅이 안 잡힌다 | 저장소 루트에서 Claude Code를 열었는지 본다 |
| 디스코드 최신 대화가 노션에 없다 | 디스코드 `#claude에게-시키기`에 "적재해줘"라고 쓴다 |
| `node ready.mjs`가 [안 됨] | 출력에 고칠 방법이 같이 나온다 |
