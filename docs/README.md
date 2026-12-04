# 팀 저장소 사용법

이 저장소는 FDE톤 팀(한상호, 신기성)의 작업 폴더다. 두 사람의 Claude가 같은 규칙·스킬·노션 연결로 일하게 한다.

## 새 노트북 설정 (5분)

필요한 것: Node.js 22 이상, git, Claude Code.

1. 저장소를 받는다.

   ```bash
   git clone https://github.com/bbbang105/fdethon-team.git
   cd fdethon-team
   ```

2. 노션 토큰을 넣는다. 토큰은 팀원에게 DM으로 받는다.

   ```bash
   cp .mcp.env.example .mcp.env   # .mcp.env 의 NOTION_TOKEN= 뒤를 받은 토큰으로 바꾼다
   ```

3. 팀 코드를 넣는다. 팀 코드는 노션 `한눈에`의 `링크` 절에 있다.

   ```bash
   cp .env.example .env           # .env 의 STRATA_CODE= 뒤를 팀 코드로 바꾼다
   node ready.mjs                 # 전부 [됨] 이면 끝
   ```

4. **이 폴더에서** Claude Code를 연다. 처음 열면 훅과 MCP를 믿을지 묻는다. 허용한다.

   ```bash
   claude
   ```

5. 확인한다. Claude에게 "노션 한눈에 읽고 내일 몇 시 시작인지 말해줘"라고 묻는다. 시각을 답하면 설정이 끝난 것이다.

## 어디에 무엇이 있나

| 찾는 것 | 위치 |
|---|---|
| 행사 정보, 회의록, 결정, 자료, 디스코드 대화 | 노션 `FDE 해커톤` (Claude에게 "노션 보고"라고 하면 된다) |
| Claude가 따르는 규칙 | [CLAUDE.md](../CLAUDE.md) |
| 팀 스킬과 새 스킬 넣는 법 | [.claude/skills/README.md](../.claude/skills/README.md) |
| 주최 측 사전 준비 안내 원문 | [README.md](../README.md) |
| 대회 서버 주소·팀 코드 | `.env` (git에 없다) |
| 노션 토큰 | `.mcp.env` (git에 없다) |
| 대회 중 받은 자료(의뢰서, 녹음, 메모) | 노션·디스코드에 올려서 쓴다. 작업 폴더에 받은 파일은 `local/` (git에 없다) |

## 서로 맞추는 방식

`올리는 사람: 고친다 → 커밋 → push` → `GitHub fdethon-team` → `받는 사람: 훅이 자동으로 받는다`

- 받기는 자동이다. `.claude/hooks/git-sync.mjs`가 세션 시작과 프롬프트마다 돈다. 2분에 한 번만 GitHub을 확인한다.
- 올리기는 자동이 아니다. Claude가 하네스 파일(`CLAUDE.md`, `.claude/`, `docs/`, `tools/`)을 고치면 바로 커밋하고 push한다(`CLAUDE.md` 규칙).
- 훅은 안전한 경우에만 받는다. 고치던 파일과 겹치거나 충돌하면 받지 않고 화면에 `[git-sync]` 한 줄로 알린다. 그때는 커밋한 뒤 `git pull --rebase`를 한다.
- 훅을 끄려면 `.claude/settings.local.json`에 `{ "env": { "FDE_GIT_SYNC": "off" } }`를 넣는다.
- 훅 점검: `node --test .claude/hooks/`

## 막힐 때

| 증상 | 할 일 |
|---|---|
| Claude가 노션을 못 읽는다 | `.mcp.env`가 있는지, 토큰이 맞는지 본다. Claude Code에서 `/mcp`로 `notion-fdethon` 상태를 본다 |
| 스킬·훅이 안 잡힌다 | 저장소 루트에서 Claude Code를 열었는지 본다 |
| 디스코드 최신 대화가 노션에 없다 | 디스코드 `#claude에게-시키기`에 "적재해줘"라고 쓴다 |
| `node ready.mjs`가 [안 됨] | 출력에 고칠 방법이 같이 나온다 |
