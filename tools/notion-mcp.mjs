#!/usr/bin/env node
// 노션 MCP 연결부. .mcp.json 이 이 파일을 실행한다.
// 토큰을 저장소에 넣지 않으려고 gitignore된 .mcp.env 의 NOTION_TOKEN 을 읽어 노션 MCP 서버에 넘긴다.
// Node만 쓰므로 맥과 윈도우에서 같게 돈다.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const envFile = join(dirname(fileURLToPath(import.meta.url)), "..", ".mcp.env");
let token = process.env.NOTION_TOKEN;
try {
  token ??= /^\s*NOTION_TOKEN\s*=\s*(.+?)\s*$/m.exec(readFileSync(envFile, "utf8"))?.[1].replace(/^(['"])(.*)\1$/, "$2");
} catch { /* 파일 없음: 아래에서 안내 */ }
if (!token || token.includes("XXXX")) {
  console.error("NOTION_TOKEN 없음. .mcp.env.example 을 .mcp.env 로 복사하고 팀원에게 받은 노션 토큰을 넣는다(docs/README.md 설정 2번).");
  process.exit(1);
}

const child = spawn("npx", ["-y", "@notionhq/notion-mcp-server"], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, OPENAPI_MCP_HEADERS: JSON.stringify({ Authorization: `Bearer ${token}`, "Notion-Version": "2025-09-03" }) },
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code) => process.exit(code ?? 0));
