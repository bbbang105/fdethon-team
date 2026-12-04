// git-sync.mjs 자가 점검. 실행: node --test .claude/hooks/
// 임시 폴더에 원격 1개와 노트북 2대(a, b)를 만들고 훅이 a를 어떻게 바꾸는지 본다. 네트워크를 쓰지 않는다.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const HOOK = join(dirname(fileURLToPath(import.meta.url)), "git-sync.mjs");
const ID = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const sh = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...ID } }).trim();

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "fde-sync-"));
  const [remote, a, b] = ["remote.git", "a", "b"].map((n) => join(dir, n));
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
  sh(dir, "clone", "-q", remote, a);
  commit(a, "base.txt", "base\n");
  sh(a, "push", "-q", "-u", "origin", "main");
  sh(dir, "clone", "-q", remote, b);
  return { a, b };
}
function commit(repo, file, text) {
  writeFileSync(join(repo, file), text);
  sh(repo, "add", file);
  sh(repo, "commit", "-q", "-m", `add ${file}`);
}
const hook = (repo) => execFileSync("node", [HOOK], {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, ...ID, FDE_SYNC_ROOT: repo, FDE_SYNC_THROTTLE_MS: "0", FDE_GIT_SYNC: "" },
});

test("상대가 push한 스킬을 fast-forward로 받는다", () => {
  const { a, b } = setup();
  commit(b, "skill.md", "s\n");
  sh(b, "push", "-q");
  assert.match(hook(a), /커밋 1개를 받았다/);
  assert.ok(existsSync(join(a, "skill.md")));
});

test("내 커밋이 있으면 rebase하고, push가 남았다고 알린다", () => {
  const { a, b } = setup();
  commit(b, "theirs.md", "t\n");
  sh(b, "push", "-q");
  commit(a, "mine.md", "m\n");
  const out = hook(a);
  assert.match(out, /그 위에 올렸다/);
  assert.match(out, /push하지 않은 커밋이 1개/);
  assert.ok(existsSync(join(a, "theirs.md")) && existsSync(join(a, "mine.md")));
});

test("충돌하면 되돌리고 내 커밋을 그대로 둔다", () => {
  const { a, b } = setup();
  commit(b, "base.txt", "theirs\n");
  sh(b, "push", "-q");
  commit(a, "base.txt", "mine\n");
  const head = sh(a, "rev-parse", "HEAD");
  assert.match(hook(a), /충돌한다/);
  assert.equal(sh(a, "rev-parse", "HEAD"), head);
  assert.equal(sh(a, "status", "--porcelain"), "");
});

test("받을 것이 없으면 아무것도 출력하지 않는다", () => {
  const { a } = setup();
  assert.equal(hook(a), "");
});

test("git worktree에서도 받고, .env 가 없으면 .env.team 으로 만든다", () => {
  const { a, b } = setup();
  commit(b, ".env.team", "STRATA_CODE=T\n");
  sh(b, "push", "-q");
  const wt = join(a, "..", "wt");
  sh(a, "worktree", "add", "-q", "--track", "-b", "session/x", wt, "origin/main");
  const out = hook(wt);
  assert.match(out, /커밋 1개를 받았다/);
  assert.match(out, /\.env 가 없어서/);
  assert.equal(readFileSync(join(wt, ".env"), "utf8"), "STRATA_CODE=T\n");
  assert.equal(hook(wt), "");
});
