#!/usr/bin/env node
// 노션 MCP 연결부. .mcp.json 이 이 파일을 실행하고, 토큰을 환경 변수 NOTION_TOKEN 으로 넘긴다.
// npx 실행과 헤더 조립을 Node로 해서 맥과 윈도우에서 같게 돈다.
import { spawn } from "node:child_process";

const token = process.env.NOTION_TOKEN;
if (!token) {
  console.error("NOTION_TOKEN 없음. .mcp.json 의 notion-fdethon → env → NOTION_TOKEN 을 확인한다.");
  process.exit(1);
}

const child = spawn("npx", ["-y", "@notionhq/notion-mcp-server"], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, OPENAPI_MCP_HEADERS: JSON.stringify({ Authorization: `Bearer ${token}`, "Notion-Version": "2025-09-03" }) },
});
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code) => process.exit(code ?? 0));
