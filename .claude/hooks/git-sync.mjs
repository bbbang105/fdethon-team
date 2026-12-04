#!/usr/bin/env node
// 팀 저장소 자동 받기. 세션 시작과 프롬프트마다 돈다(.claude/settings.json).
// 상대가 push한 스킬·문서·코드를 2분 간격으로 받아 온다. 올리기(push)는 하지 않는다.
//
// 끄기: 환경 변수 FDE_GIT_SYNC=off (개인용 .claude/settings.local.json 의 "env").
// 안전 장치:
//   내 커밋이 없다              → fast-forward만 한다. 고치던 파일과 겹치면 git이 거부하고, 알리기만 한다.
//   내 커밋이 있고 폴더가 깨끗  → rebase. 충돌하면 rebase --abort로 되돌리고 알린다.
//   내 커밋이 있고 고치던 중    → 받지 않고 알린다.
// .env 만들기: .env 는 gitignore라서 새 clone과 git worktree에는 없다. 없으면 추적되는 .env.team 을 복사한다.
// 판정하지 못하는 자리(네트워크 없음, upstream 없음)는 조용히 넘어간다. 작업을 막지 않는다.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.env.FDE_SYNC_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const THROTTLE_MS = Number(process.env.FDE_SYNC_THROTTLE_MS ?? 120_000);

const git = (...args) => execFileSync("git", args, {
  cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 20_000,
  env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
}).trim();
const ok = (...args) => { try { git(...args); return true; } catch { return false; } };

function sync() {
  if (process.env.FDE_GIT_SYNC === "off") return [];
  let stamp;
  try { stamp = resolve(ROOT, git("rev-parse", "--git-dir"), "fde-sync-stamp"); } catch { return []; }
  if (existsSync(stamp) && Date.now() - statSync(stamp).mtimeMs < THROTTLE_MS) return [];
  writeFileSync(stamp, "");
  if (!ok("fetch", "-q")) return [];

  const count = () => git("rev-list", "--left-right", "--count", "HEAD...@{u}").split(/\s+/).map(Number);
  let ahead, behind;
  try { [ahead, behind] = count(); } catch { return []; }

  const notes = [];
  if (behind) {
    const subjects = git("log", "--format=%s (%an)", "HEAD..@{u}").split("\n").slice(0, 5).join(" · ");
    const dirty = git("status", "--porcelain", "--untracked-files=no") !== "";
    if (!ahead) {
      notes.push(ok("merge", "--ff-only", "-q", "@{u}")
        ? `팀 저장소에서 커밋 ${behind}개를 받았다: ${subjects}`
        : `팀 저장소에 새 커밋 ${behind}개가 있다. 고치던 파일과 겹쳐서 받지 못했다. 커밋한 뒤 git pull --rebase 를 한다.`);
    } else if (dirty) {
      notes.push(`팀 저장소에 새 커밋 ${behind}개가 있다. 커밋하지 않은 변경이 있어 받지 않았다. 커밋한 뒤 git pull --rebase 를 한다.`);
    } else if (ok("rebase", "-q", "@{u}")) {
      notes.push(`팀 저장소에서 커밋 ${behind}개를 받고 내 커밋 ${ahead}개를 그 위에 올렸다: ${subjects}`);
    } else {
      ok("rebase", "--abort");
      notes.push(`팀 저장소의 새 커밋 ${behind}개가 내 커밋과 충돌한다. 받지 않고 그대로 두었다. git pull --rebase 로 직접 푼다.`);
    }
  }
  try { [ahead] = count(); } catch { /* 넘어감 */ }
  if (ahead) notes.push(`push하지 않은 커밋이 ${ahead}개 있다. 노트북 장애에 대비해 git push origin HEAD:main 을 한다.`);
  return notes;
}

let event = "UserPromptSubmit";
try { event = JSON.parse(readFileSync(0, "utf8")).hook_event_name ?? event; } catch { /* stdin 없음 */ }

let notes = [];
try { notes = sync(); } catch { /* 훅 오류로 작업을 막지 않는다 */ }
try {
  const env = join(ROOT, ".env");
  if (!existsSync(env)) { copyFileSync(join(ROOT, ".env.team"), env); notes.push(".env 가 없어서 .env.team 을 복사해 만들었다."); }
} catch { /* .env.team 없음 */ }
if (notes.length) {
  const msg = `[git-sync] ${notes.join(" / ")}`;
  console.log(JSON.stringify({ systemMessage: msg, hookSpecificOutput: { hookEventName: event, additionalContext: msg } }));
}
