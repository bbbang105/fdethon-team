#!/usr/bin/env node
// STRATA API 탐색기 — 읽기 전용, 호출 한도 준수, 결과는 이 노트북 폴더 안에만 남긴다.
// 의존성 없음. Node 18+ 만 있으면 된다.
//
// 쓰는 법 (대회 폴더 = .env 가 있는 폴더에서):
//   node explore.mjs --plan plan.json            계획대로 호출하고 보고서를 만든다
//   node explore.mjs --plan plan.json --discover 응답 안에 보이는 /api/... 경로도 GET으로 따라가 본다
//   node explore.mjs --report-only               이미 받은 결과로 보고서만 다시 만든다
//   node explore.mjs --csv a.csv,b.csv           내려받은 표 파일도 같이 분석한다(--plan 없이도 됨)
//
// 옵션: --env .env  --out _explore  --delay 1000(ms, 호출 사이 간격)  --max-calls 60
//       --max-pages 3  --samples 2(상세 조회에 쓸 id 개수)  --allow-write(계획에 allowWrite:true 인 것만)

import fs from "node:fs";
import path from "node:path";

// ───────── 인자 ─────────
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : def; };
const flag = (name) => argv.includes(`--${name}`);
const OUT = path.resolve(opt("out", "_explore"));
const ENV_FILE = path.resolve(opt("env", ".env"));
const DELAY = Math.max(300, Number(opt("delay", 1000)));
const MAX_CALLS = Number(opt("max-calls", 60));
const MAX_PAGES = Number(opt("max-pages", 3));
const SAMPLES = Number(opt("samples", 2));
const PLAN_FILE = opt("plan", null);
const CSV_FILES = (opt("csv", "") || "").split(",").map((s) => s.trim()).filter(Boolean);
const DISCOVER = flag("discover");
const ALLOW_WRITE = flag("allow-write");
const REPORT_ONLY = flag("report-only");

// ───────── .env ─────────
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
loadEnv(ENV_FILE);

// ───────── 유틸 ─────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safe = (s) => String(s).replace(/[^A-Za-z0-9가-힣._-]+/g, "_").slice(0, 80);
const get = (obj, dot) => dot.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
const ISO = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const log = (...a) => console.log(...a);

// ───────── 호출 ─────────
let calls = 0;
let lastCall = 0;
async function call(base, code, plan, method, pth, query) {
  if (calls >= MAX_CALLS) return { skipped: "호출 상한(--max-calls) 도달" };
  const wait = lastCall + DELAY - Date.now();
  if (wait > 0) await sleep(wait);
  const qs = query && Object.keys(query).length ? "?" + new URLSearchParams(query).toString() : "";
  const url = base + pth + qs;
  const headers = { Accept: "application/json" };
  const tmpl = plan.headers || { Authorization: "Bearer {CODE}" };
  for (const [k, v] of Object.entries(tmpl)) headers[k] = String(v).replace("{CODE}", code);
  for (let attempt = 0; attempt < 4; attempt++) {
    calls++;
    lastCall = Date.now();
    const t0 = Date.now();
    try {
      const res = await fetch(url, { method, headers, signal: AbortSignal.timeout(20000) });
      const text = await res.text();
      let body = text;
      try { body = JSON.parse(text); } catch { /* 텍스트 응답 */ }
      if (res.status === 429 && attempt < 3) {
        const ra = Math.min(60, Number(res.headers.get("retry-after")) || 10);
        log(`  429 한도 — ${ra}초 기다렸다 다시 시도`);
        await sleep(ra * 1000);
        continue;
      }
      return { status: res.status, ms: Date.now() - t0, bytes: text.length, body, path: pth + qs };
    } catch (err) {
      if (attempt === 0) { await sleep(3000); continue; }
      return { status: 0, ms: Date.now() - t0, error: String(err?.cause?.code ?? err?.message ?? err), path: pth + qs };
    }
  }
  return { status: 429, error: "429가 계속됨", path: pth + qs };
}

// 응답에서 "레코드 배열"을 찾는다
function findRecords(body) {
  if (Array.isArray(body)) return { records: body.filter((x) => x && typeof x === "object"), key: "(루트)" };
  if (!body || typeof body !== "object") return { records: [], key: null };
  const pref = ["items", "data", "results", "rows", "records", "list"];
  for (const k of pref) if (Array.isArray(body[k]) && body[k].some((x) => x && typeof x === "object")) return { records: body[k], key: k };
  let best = null;
  for (const [k, v] of Object.entries(body)) if (Array.isArray(v) && v.some((x) => x && typeof x === "object") && (!best || v.length > best.records.length)) best = { records: v, key: k };
  if (best) return best;
  if (body.data && typeof body.data === "object" && !Array.isArray(body.data)) return { records: [body.data], key: "data(단건)" };
  return { records: [body], key: "(단건)" };
}

function flatten(rec, prefix = "", out = {}, depth = 0) {
  for (const [k, v] of Object.entries(rec)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v) && depth < 2) flatten(v, key, out, depth + 1);
    else if (Array.isArray(v)) {
      if (v.every((x) => x === null || typeof x !== "object")) out[key] = v.join("|");
      else {
        out[key] = `[목록 ${v.length}개]`;
        // 목록 안 항목의 필드도 따로 모은다(예: items[].product_id) — 연결 찾기에 쓴다
        for (const item of v.slice(0, 50)) if (item && typeof item === "object" && !Array.isArray(item))
          for (const [sk, sv] of Object.entries(item)) if (sv === null || typeof sv !== "object") (out[`${key}[].${sk}`] ??= { __multi: [] }).__multi.push(sv);
      }
    }
    else out[key] = v;
  }
  return out;
}

function findApiPaths(body, base, acc = new Set(), depth = 0) {
  if (depth > 6 || acc.size > 40) return acc;
  if (typeof body === "string") {
    let s = body.startsWith(base) ? body.slice(base.length) : body;
    if (/^\/api\/[A-Za-z0-9_\-/.]*$/.test(s) && s.length < 120) acc.add(s.replace(/\/+$/, ""));
  } else if (Array.isArray(body)) body.slice(0, 20).forEach((x) => findApiPaths(x, base, acc, depth + 1));
  else if (body && typeof body === "object") Object.values(body).forEach((x) => findApiPaths(x, base, acc, depth + 1));
  return acc;
}

// ───────── 탐색 실행 ─────────
async function crawl(plan) {
  const base = (process.env[plan.baseUrlEnv || "STRATA_URL"] || "").trim().replace(/\/+$/, "");
  const code = (process.env[plan.authEnv || "STRATA_CODE"] || "").trim();
  if (!base) throw new Error(".env에 STRATA_URL이 없습니다.");
  if (!code || code.includes("XXXX")) throw new Error(".env의 STRATA_CODE가 비어 있거나 예시값입니다.");
  fs.mkdirSync(path.join(OUT, "raw"), { recursive: true });

  const eps = (plan.endpoints || []).map((e) => ({ method: "GET", group: "기타", ...e }));
  const results = {}; // id -> {ep, pages:[...], records:[]}
  const done = new Set();
  const discovered = [];

  const runEp = async (ep, pth) => {
    const pages = [];
    let records = [];
    let query = { ...(ep.params || {}) };
    const pg = ep.paginate;
    if (pg?.mode === "page") query[pg.param] = pg.start ?? 1;
    for (let p = 0; p < (pg ? MAX_PAGES : 1); p++) {
      const r = await call(base, code, plan, ep.method, pth, query);
      if (r.skipped) { pages.push(r); break; }
      const file = path.join(OUT, "raw", `${safe(ep.id)}__${safe(pth)}__p${p + 1}.json`);
      fs.writeFileSync(file, JSON.stringify({ request: { method: ep.method, path: r.path }, status: r.status, ms: r.ms, body: r.body ?? null, error: r.error }, null, 2));
      const found = r.status >= 200 && r.status < 300 ? findRecords(r.body) : { records: [], key: null };
      pages.push({ status: r.status, ms: r.ms, path: r.path, code: r.body?.code, error: r.error, recordKey: found.key, count: found.records.length });
      records = records.concat(found.records);
      log(`  ${ep.method} ${r.path} → ${r.status || r.error} (${r.ms ?? "-"}ms, ${found.records.length}건)`);
      if (DISCOVER && r.status >= 200 && r.status < 300) for (const d of findApiPaths(r.body, base)) discovered.push(d);
      if (!pg || r.status < 200 || r.status >= 300 || !found.records.length) break;
      if (pg.mode === "page") query[pg.param] = Number(query[pg.param]) + 1;
      else { const nx = get(r.body, pg.next); if (!nx) break; query[pg.param] = nx; }
    }
    return { pages, records };
  };

  // 경로에 {자리}가 없는 것부터, 그 다음 앞 결과에서 id를 받아 채운다
  for (let round = 0; round < 4; round++) {
    let progress = false;
    for (const ep of eps) {
      if (done.has(ep.id)) continue;
      const holes = [...ep.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      if (ep.method !== "GET" && !(ALLOW_WRITE && ep.allowWrite)) { results[ep.id] = { ep, pages: [{ skipped: "쓰기 요청이라 호출하지 않음" }], records: [] }; done.add(ep.id); continue; }
      if (!holes.length) {
        log(`[${ep.group}] ${ep.id}`);
        results[ep.id] = { ep, ...(await runEp(ep, ep.path)) };
        done.add(ep.id); progress = true; continue;
      }
      const values = {};
      let ready = true;
      for (const h of holes) {
        const src = ep.fill?.[h];
        if (!src) { ready = false; break; }
        const [srcId, ...fld] = src.split(".");
        if (!done.has(srcId)) { ready = false; break; }
        const vals = [...new Set((results[srcId]?.records || []).map((r) => get(r, fld.join("."))).filter((v) => v != null && v !== ""))].slice(0, SAMPLES);
        values[h] = vals;
      }
      if (!ready) continue;
      log(`[${ep.group}] ${ep.id}`);
      const combos = Math.max(...holes.map((h) => values[h].length), 0);
      const agg = { ep, pages: [], records: [] };
      if (!combos) agg.pages.push({ skipped: "채울 id 값을 앞 결과에서 찾지 못함" });
      for (let i = 0; i < combos; i++) {
        const pth = ep.path.replace(/\{(\w+)\}/g, (_, h) => encodeURIComponent(values[h][Math.min(i, values[h].length - 1)]));
        const r = await runEp(ep, pth);
        agg.pages.push(...r.pages); agg.records.push(...r.records);
      }
      results[ep.id] = agg; done.add(ep.id); progress = true;
    }
    if (!progress) break;
  }
  for (const ep of eps) if (!done.has(ep.id)) results[ep.id] = { ep, pages: [{ skipped: "경로의 {자리}를 채울 방법이 계획에 없음(fill)" }], records: [] };

  // 발견한 경로 따라가기
  const known = new Set(eps.map((e) => e.path));
  const extra = [...new Set(discovered)].filter((d) => !known.has(d)).slice(0, 20);
  for (const d of extra) {
    const seg = d.replace(/^\/api\//, "").split("/")[0] || d;
    const ep = { id: `발견:${d}`, method: "GET", path: d, group: `${seg} (응답에서 발견)`, desc: "계획에 없고 서버 응답에 나온 경로" };
    log(`[발견] ${d}`);
    results[ep.id] = { ep, ...(await runEp(ep, d)) };
  }
  return results;
}

// ───────── CSV ─────────
function parseCSV(text) {
  const rows = []; let row = []; let cell = ""; let q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((x) => x !== ""));
  return (body || []).map((r) => Object.fromEntries(head.map((h, i) => {
    const v = r[i] ?? "";
    return [h, v === "" ? null : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v];
  })));
}

// ───────── 분석 ─────────
const KEYNAME = /(^id$|_id$|Id$|^code$|_code$|_no$|^sku$)/;
const MONEY = /(qty|quantity|price|amount|stock|count|total|cost|수량|금액|재고|가격)/i;
const STATUSNAME = /(status|state|stage|step|type|category|channel|reason|grade|상태|단계|유형|구분|사유)/i;

function profile(id, ep, records, pages) {
  const flat = records.map((r) => flatten(r));
  const names = [...new Set(flat.flatMap((r) => Object.keys(r)))];
  const fields = names.map((name) => {
    const vals = flat.flatMap((r) => (r[name] && r[name].__multi ? r[name].__multi : [r[name]]));
    const present = vals.filter((v) => v !== null && v !== undefined && v !== "");
    const types = {};
    for (const v of present) { const t = typeof v === "string" && ISO.test(v) ? "날짜" : typeof v === "number" ? "숫자" : typeof v === "boolean" ? "참/거짓" : "글자"; types[t] = (types[t] || 0) + 1; }
    const distinct = new Map();
    for (const v of present) { const k = String(v); distinct.set(k, (distinct.get(k) || 0) + 1); }
    const f = { name, filled: present.length, total: vals.length, types, distinct: distinct.size, examples: [...distinct.keys()].slice(0, 3) };
    const nums = present.filter((v) => typeof v === "number");
    if (nums.length) f.num = { min: Math.min(...nums), max: Math.max(...nums), sum: nums.reduce((a, b) => a + b, 0), mean: nums.reduce((a, b) => a + b, 0) / nums.length, negatives: nums.filter((n) => n < 0).length };
    const dates = present.filter((v) => typeof v === "string" && ISO.test(v)).sort();
    if (dates.length) f.date = { min: dates[0], max: dates[dates.length - 1] };
    if (distinct.size && distinct.size <= 12 && present.length >= 3 && distinct.size < present.length) f.dist = [...distinct.entries()].sort((a, b) => b[1] - a[1]);
    f.isKey = KEYNAME.test(name.split(".").pop()) || (distinct.size === present.length && present.length > 1 && name.split(".").pop().toLowerCase() === "id");
    f.isStatus = !!f.dist && f.distinct >= 2 && !name.includes("[]") && !String(f.examples[0]).startsWith("[목록") && (STATUSNAME.test(name) || types["글자"] === present.length);
    f._set = new Set(present.map(String));
    return f;
  });
  const key = fields.find((f) => f.name === (ep.key || "id")) || fields.find((f) => f.name.split(".").pop().toLowerCase() === "id");
  const preview = flat.slice(0, 20).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v && v.__multi ? v.__multi.join("|") : v])));
  return { id, ep, pages, count: records.length, fields, key: key?.name, preview, columns: names.filter((n) => !n.includes("[]")) };
}

function analyze(results, csvTables) {
  const ents = [];
  for (const [id, r] of Object.entries(results)) ents.push(profile(id, r.ep, r.records, r.pages));
  for (const t of csvTables) ents.push(profile(t.id, { id: t.id, method: "FILE", path: t.file, group: "로컬 표 파일", desc: "내려받은 파일" }, t.records, [{ status: "파일", count: t.records.length }]));

  // 관계: 어떤 필드 값이 다른 목록의 id 값과 겹치는가
  const relations = [];
  for (const a of ents) for (const f of a.fields) {
    if (f.name === a.key || !f._set.size || f.num?.max > 1e12) continue;
    for (const b of ents) {
      if (a === b || !b.key) continue;
      const bk = b.fields.find((x) => x.name === b.key);
      if (!bk?._set.size) continue;
      let hit = 0; for (const v of f._set) if (bk._set.has(v)) hit++;
      const ratio = hit / f._set.size;
      if (hit >= 1 && ratio >= 0.5 && (f.isKey || f.name.toLowerCase().includes(b.id.split(/[.:/]/)[0].toLowerCase().replace(/s$/, "")) || ratio >= 0.8)) relations.push({ from: a.id, field: f.name, to: b.id, ratio, hit });
    }
  }

  // 이상 신호
  const flags = [];
  for (const e of ents) {
    if (!e.count) continue;
    for (const f of e.fields) {
      const miss = 1 - f.filled / f.total;
      if (miss >= 0.2 && f.total >= 5) flags.push({ where: e.id, field: f.name, kind: "빈 값이 많음", detail: `${Math.round(miss * 100)}%가 비어 있음`, ask: `「${f.name}」이 비어 있는 건 어떤 경우인가요? 누가 언제 채우나요?` });
      if (Object.keys(f.types).length > 1) flags.push({ where: e.id, field: f.name, kind: "형식이 섞임", detail: Object.entries(f.types).map(([t, n]) => `${t} ${n}`).join(", "), ask: `「${f.name}」 값의 형식이 제각각인데, 입력하는 곳이 여러 군데인가요?` });
      if (f.num?.negatives && MONEY.test(f.name)) flags.push({ where: e.id, field: f.name, kind: "음수", detail: `음수 ${f.num.negatives}건`, ask: `「${f.name}」이 음수인 건 반품·취소·오류 중 무엇인가요?` });
      if (f.dist) {
        const low = new Map();
        for (const [v] of f.dist) { const k = String(v).trim().toLowerCase().replace(/[\s_-]/g, ""); low.set(k, (low.get(k) || 0) + 1); }
        if ([...low.values()].some((n) => n > 1)) flags.push({ where: e.id, field: f.name, kind: "같은 뜻 다른 표기", detail: f.dist.map(([v]) => v).join(", "), ask: `「${f.name}」에 표기가 다른 같은 값이 있는데, 부서마다 쓰는 말이 다른가요?` });
      }
      if (e.key === f.name && f.distinct < f.filled) flags.push({ where: e.id, field: f.name, kind: "id 중복", detail: `${f.filled}건 중 고유 ${f.distinct}개`, ask: "같은 건이 두 번 등록되는 경우가 있나요?" });
    }
  }
  for (const r of relations) if (r.ratio < 1) flags.push({ where: r.from, field: r.field, kind: "연결이 끊긴 값", detail: `${Math.round((1 - r.ratio) * 100)}%가 「${r.to}」에서 찾아지지 않음`, ask: `「${r.field}」이 가리키는 대상이 없는 건 삭제됐거나 다른 시스템에 있는 건가요?` });
  for (const e of ents) for (const p of e.pages) if (p.status && p.status >= 400) flags.push({ where: e.id, field: "-", kind: `응답 ${p.status}`, detail: [p.code, p.error].filter(Boolean).join(" ") || p.path, ask: p.status === 403 ? "이 기능은 언제 열리나요? 권한이 따로 필요한가요?" : "이 기능이 실패하는 이유를 확인해야 합니다." });
  return { ents, relations, flags };
}

// ───────── 보고서 (디자인 박스 적용) ─────────
// 색·글꼴·부품은 assets/tokens.css, assets/components.css를 그대로 읽어 파일 안에 넣는다.
// 규칙(DESIGN.md): 순백 강조는 화면당 한 곳, 색은 상태에만 글자와 함께, 한글, 숫자에 단위, 장식 없음.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => (typeof n === "number" ? (Number.isInteger(n) ? n.toLocaleString("ko-KR") : n.toLocaleString("ko-KR", { maximumFractionDigits: 2 })) : esc(n));
const ASSETS = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "assets");
const readAsset = (f) => { try { return fs.readFileSync(path.join(ASSETS, f), "utf8"); } catch { return ""; } };
const shortId = (id) => id.replace(/^발견:\/api\//, "").replace(/^파일:/, "");

function statusBadge(p) {
  if (p.skipped) return `<span class="badge">${esc(p.skipped.startsWith("쓰기") ? "호출 안 함 · 쓰기" : p.skipped)}</span>`;
  if (p.status === "파일") return `<span class="badge">파일</span>`;
  if (p.status >= 200 && p.status < 300) return `<span class="badge badge-ok">정상 ${p.status}</span>`;
  if (p.status === 403 || p.status === 423) return `<span class="badge badge-warn">${p.status === 423 ? "시작 전" : "잠김"} ${p.status}${p.code ? ` ${esc(p.code)}` : ""}</span>`;
  return `<span class="badge badge-danger">실패 ${esc(p.status || "")} ${esc(p.error || p.code || "")}</span>`;
}

function graphSVG(ents, relations) {
  const nodes = ents.filter((e) => e.count && relations.some((r) => r.from === e.id || r.to === e.id));
  if (!nodes.length) return `<div class="empty"><h3>연결을 찾지 못했습니다</h3><p class="small">목록 응답에 id가 있어야 연결을 볼 수 있습니다.</p></div>`;
  const inCount = (n) => relations.filter((r) => r.to === n.id).length;
  const hub = [...nodes].sort((a, b) => inCount(b) - inCount(a))[0];
  const W = 1000, H = Math.max(460, 46 * nodes.length), cx = W / 2, cy = H / 2, RX = W / 2 - 120, RY = H / 2 - 56;
  const pos = Object.fromEntries(nodes.map((n, i) => { const a = (2 * Math.PI * i) / nodes.length - Math.PI / 2; return [n.id, [cx + RX * Math.cos(a), cy + RY * Math.sin(a)]]; }));
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="데이터 연결도" style="width:100%;height:auto;font-family:var(--font)"><defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="var(--text-sub)"/></marker></defs>`;
  for (const r of relations) {
    if (!pos[r.from] || !pos[r.to]) continue;
    const [x1, y1] = pos[r.from], [x2, y2] = pos[r.to];
    const d = Math.hypot(x2 - x1, y2 - y1) || 1, k = Math.min(0.4, 74 / d);
    s += `<line x1="${x1 + (x2 - x1) * k}" y1="${y1 + (y2 - y1) * k}" x2="${x2 - (x2 - x1) * k}" y2="${y2 - (y2 - y1) * k}" stroke="var(--line-strong)" stroke-width="1.5" marker-end="url(#ar)"/>`;
    s += `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 6}" text-anchor="middle" font-size="12" fill="var(--text-sub)">${esc(r.field)}${r.ratio < 1 ? ` · ${Math.round(r.ratio * 100)}%` : ""}</text>`;
  }
  for (const n of nodes) {
    const [x, y] = pos[n.id];
    const isHub = n === hub && inCount(n) > 1;
    const label = shortId(n.id);
    s += `<g class="gnode" data-id="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(label)} 앞 20건 보기"><rect x="${x - 84}" y="${y - 26}" width="168" height="52" rx="2" fill="var(--surface)" stroke="${isHub ? "var(--accent)" : "var(--line-strong)"}" stroke-width="${isHub ? 2 : 1}"/>`;
    s += `<text x="${x}" y="${y - 4}" text-anchor="middle" font-size="14" font-weight="700" fill="${isHub ? "var(--accent)" : "var(--text)"}">${esc(label.length > 20 ? label.slice(0, 19) + "…" : label)}</text>`;
    s += `<text x="${x}" y="${y + 15}" text-anchor="middle" font-size="12" fill="var(--text-mute)">${esc(n.ep.group.slice(0, 14))} · ${fmt(n.count)}건</text></g>`;
  }
  return { svg: s + "</svg>", hub: hub && inCount(hub) > 1 ? hub : null };
}

// 3문장 초안: 데이터에서 자동으로 채운다. 사람이 확인하고 고친다.
function drafts(okEnts, statusFields, flags) {
  const groups = [...new Set(okEnts.filter((e) => e.ep.method !== "FILE" && e.ep.group !== "상태").map((e) => e.ep.group.replace(/ \(응답에서 발견\)$/, "")))];
  const s1 = groups.length ? `이 회사는 ${groups.slice(0, 5).join(", ")} 업무를 시스템으로 처리한다.` : "데이터가 나온 기능이 아직 없다.";
  const sf = statusFields.find(({ f }) => /status|state|stage|상태|단계/i.test(f.name)) || statusFields[0];
  let s2 = "일의 단계를 보여 주는 상태값을 찾지 못했다.";
  if (sf) {
    const flow = sf.f.dist.map(([v]) => v).join(", ");
    s2 = `${sf.e.ep.group}의 「${sf.f.name}」에는 ${flow} 값이 있다. 이 값들을 일의 순서로 놓으면 흐름이 보인다.`;
    if (flags[0]) s2 += ` 가장 먼저 눈에 띄는 신호는 ${flags[0].where}의 「${flags[0].field}」 ${flags[0].kind}(${flags[0].detail})이다.`;
  }
  const s3 = flags.length ? `그래서 인터뷰에서 먼저 묻는다: ${flags.slice(0, 2).map((f) => f.ask).join(" / ")}` : "이상 신호가 없으니 의뢰서의 요청이 실제 업무에서 어디에 걸리는지부터 묻는다.";
  return [s1, s2, s3];
}

// ───────── 칸 설명 (호버) ─────────
// 의미는 두 곳에서 온다. ① _explore/columns.json(Claude가 데이터를 읽고 쓴 해석) ② 칸 이름으로 추정한 기본 뜻.
// 사실(형식·채움·분포·연결)은 데이터에서 바로 계산한다.
const NAME_MEANING = [
  [/^id$/, "이 건 하나하나를 구분하는 고유 번호"],
  [/_id$|Id$/, "다른 데이터의 id를 담아 그쪽을 가리키는 연결 칸"],
  [/^(sku|item_code|product_code)$/, "상품 품목을 구분하는 코드"],
  [/(^|_)(name|title)$/, "이름"],
  [/price|unit_price|가격/, "가격(한 개당 금액일 가능성)"],
  [/(qty|quantity|수량)/, "수량"],
  [/(stock|inventory|on_hand|재고)/, "재고 수량"],
  [/(total|amount|sales|revenue|금액|매출)/, "금액 합계"],
  [/(cost|원가)/, "원가·비용"],
  [/(discount|할인)/, "할인"],
  [/(status|state|상태)/, "일이 지금 어느 단계에 있는지 나타내는 상태값"],
  [/(stage|step|단계)/, "진행 단계"],
  [/(category|type|kind|분류|유형)/, "분류"],
  [/(channel|채널)/, "판매·접수 경로(온라인, 매장 등)"],
  [/(grade|tier|level|등급)/, "등급"],
  [/(season|시즌)/, "시즌(예: 26 FW)"],
  [/(warehouse|store|location|site|창고|매장)/, "창고나 매장 위치"],
  [/(reason|사유)/, "사유"],
  [/(note|memo|comment|비고|메모)/, "사람이 적은 메모"],
  [/(owner|assignee|manager|담당)/, "담당자"],
  [/(email|phone|mobile|address|연락처|주소)/, "연락처 정보(개인정보, 밖으로 옮기지 않음)"],
  [/(_at|_date|date|time|일시|날짜)$/, "일이 일어난 날짜나 시각"],
  [/^(is_|has_)|(flag|yn)$/, "예/아니오 표시"],
  [/(count|cnt|건수)/, "개수"],
  [/(rate|ratio|percent|율)/, "비율"],
];
function guessMeaning(name) {
  const last = name.split(".").pop();
  for (const [re, m] of NAME_MEANING) if (re.test(last) || re.test(last.toLowerCase())) return m;
  return null;
}

function buildData(ents, relations, notes) {
  const out = {};
  for (const e of ents.filter((x) => x.count)) {
    const cols = e.columns;
    const info = {};
    for (const c of cols) {
      const f = e.fields.find((x) => x.name === c);
      const note = notes?.[e.id]?.[c] || notes?.[shortId(e.id)]?.[c] || {};
      const facts = [];
      if (f) {
        facts.push(`형식 ${Object.keys(f.types).join(", ") || "-"} · 채워진 비율 ${Math.round((f.filled / (f.total || 1)) * 100)}% · 값 종류 ${f.distinct.toLocaleString("ko-KR")}개`);
        if (f.dist) facts.push("분포: " + f.dist.slice(0, 6).map(([v, n]) => `${v} ${Math.round((n / f.filled) * 100)}%`).join(", ") + (f.dist.length > 6 ? " …" : ""));
        else if (f.num) facts.push(`범위 ${fmt(f.num.min)} ~ ${fmt(f.num.max)} · 평균 ${fmt(f.num.mean)}${f.num.negatives ? ` · 음수 ${f.num.negatives}건` : ""}`);
        else if (f.date) facts.push(`기간 ${f.date.min} ~ ${f.date.max}`);
        else if (f.examples.length) facts.push("예: " + f.examples.map((x) => String(x).slice(0, 30)).join(", "));
      }
      for (const r of relations.filter((r) => r.from === e.id && (r.field === c || r.field.startsWith(c + "[]."))))
        facts.push(`→ ${shortId(r.to)}의 id를 가리킴 (값의 ${Math.round(r.ratio * 100)}%가 일치${r.ratio < 1 ? ", 나머지는 대상 없음" : ""})`);
      if (c === e.key) for (const r of relations.filter((r) => r.to === e.id)) facts.push(`← ${shortId(r.from)}의 「${r.field}」가 이 값을 가리킴`);
      if (String(f?.examples?.[0] ?? "").startsWith("[목록")) facts.push(`안에 여러 항목이 든 목록. 세부 칸은 필드 상세의 「${c}[].…」`);
      const guessed = guessMeaning(c);
      info[c] = {
        meaning: note.meaning || guessed || "이름만으로는 뜻을 알 수 없음. 인터뷰에서 확인",
        source: note.meaning ? "Claude 해석" : guessed ? "칸 이름으로 추정" : "확인 필요",
        facts,
        values: (() => { const v = Object.fromEntries(Object.entries(note.values || {}).filter(([, m]) => m)); return Object.keys(v).length ? v : null; })(),
      };
    }
    out[e.id] = {
      title: shortId(e.id), group: e.ep.group, count: e.count,
      cols,
      rows: e.preview.map((r) => cols.map((c) => (r[c] === null || r[c] === undefined ? "" : String(r[c]).slice(0, 80)))),
      info,
    };
  }
  return out;
}

function report({ ents, relations, flags }, meta) {
  const okEnts = ents.filter((e) => e.count);
  const statusFields = okEnts.flatMap((e) => e.fields.filter((f) => f.isStatus).map((f) => ({ e, f })));
  const moneyFields = okEnts.flatMap((e) => e.fields.filter((f) => f.num && MONEY.test(f.name)).map((f) => ({ e, f })));
  const groups = [...new Set(ents.map((e) => e.ep.group))];
  const apiCount = ents.filter((e) => e.ep.method !== "FILE").length;
  const g = graphSVG(ents, relations);
  const [d1, d2, d3] = drafts(okEnts, statusFields, flags);
  const guide = (t) => `<div class="alert"><div><strong>이렇게 읽어요</strong><br><span class="sub">${t}</span></div></div>`;
  const table = (head, rows, rightCols = []) => `<div class="table-wrap"><table class="table"><thead><tr>${head.map((h, i) => `<th${rightCols.includes(i) ? ' class="right"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  const tabs = ["한눈에", "기능 목록", "데이터 연결", "이상 신호·질문", "필드 상세", "데이터 미리보기"];

  const page = `
.tab-panel{display:none}.tab-panel.is-on{display:flex}
details.card>summary{cursor:pointer;list-style:none}details.card>summary::-webkit-details-marker{display:none}
details.card>summary::before{content:"＋ ";color:var(--text-mute)}details.card[open]>summary::before{content:"－ "}
.bar-row{display:grid;grid-template-columns:200px 1fr 120px;gap:var(--sp-3);align-items:center;padding:6px 0;border-top:var(--border)}
.draft{border-left:2px solid var(--line-strong);padding-left:var(--sp-3)}
.chip{display:inline-block;margin:2px 4px 2px 0}
.graph-wrap{position:relative;min-height:520px}
.pop{position:absolute;inset:0;z-index:5;background:var(--bg);border:1px solid var(--line-strong);border-radius:var(--radius);padding:var(--sp-4);display:flex;flex-direction:column;gap:var(--sp-3)}
.pop[hidden]{display:none}.pop .table-wrap{flex:1;min-height:0;overflow:auto}.pop .table th{position:sticky;top:0;z-index:1}
.gnode{cursor:pointer;outline:none}.gnode:hover rect,.gnode:focus rect{stroke:var(--text);stroke-width:2}.gnode.is-picked rect{stroke:var(--text);stroke-width:2;fill:var(--surface-2)}
th[data-col]{cursor:help;text-decoration:underline dotted var(--text-mute);text-underline-offset:3px}
td.has-v{cursor:help;text-decoration:underline dotted var(--text-mute);text-underline-offset:3px}
#tip{position:fixed;z-index:10;display:none;max-width:380px;background:var(--surface-2);border:1px solid var(--line-strong);border-radius:var(--radius);padding:var(--sp-3);font-size:var(--fs-small);color:var(--text);pointer-events:none}
#tip p{margin-top:var(--sp-1)}#tip ul{margin:var(--sp-2) 0 0;padding-left:var(--sp-4);color:var(--text-sub)}#tip li{margin:2px 0}`;

  let h = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>STRATA 시스템 지도</title>
<style>${readAsset("tokens.css")}</style><style>${readAsset("components.css")}${page}</style></head><body>
<header class="topbar"><span class="brand">STRATA 시스템 지도</span><span class="label num">${esc(meta.when)} · 호출 ${meta.calls}번 · 읽기 전용</span></header>
<main class="page stack-lg">
<section class="stack"><h1>기능 ${apiCount}개 중 ${okEnts.filter((e) => e.ep.method !== "FILE").length}개에서 데이터가 나왔고, 이상 신호가 ${flags.length}개 있다</h1>
<p class="sub">이 파일은 git 저장소와 다른 팀에 내보내지 않는다. 팀 노션·팀 디스코드에는 올려도 된다.</p></section>
<div class="grid-3">
<div class="stat"><span class="label">받은 데이터</span><span class="stat-value num">${fmt(okEnts.reduce((a, e) => a + e.count, 0))}건</span><span class="small sub">기능 ${okEnts.length}개에서</span></div>
<div class="stat"><span class="label">찾은 데이터 연결</span><span class="stat-value num">${relations.length}개</span><span class="small sub">${g.hub ? `중심 데이터: ${esc(shortId(g.hub.id))}` : "중심 데이터 없음"}</span></div>
<div class="stat"><span class="label">이상 신호</span><span class="stat-value num accent">${flags.length}개</span><span class="small sub">인터뷰 질문 후보 ${flags.length}개</span></div>
</div>
<nav class="tabs">${tabs.map((t, i) => `<button class="tab${i ? "" : " is-active"}" data-t="${i}">${t}</button>`).join("")}</nav>`;

  // 0 한눈에
  h += `<section class="tab-panel is-on stack-lg">
${guide("먼저 아래 세 문장을 읽고, 맞는지 다른 탭에서 확인합니다. 순서는 기능 목록 → 데이터 연결 → 이상 신호·질문입니다. 세 문장을 내 말로 고쳐 쓸 수 있으면 시스템을 이해한 것입니다.")}
<div class="card stack"><div class="row-between"><h3>세 문장 초안</h3><span class="badge badge-warn">자동 작성 · 확인 필요</span></div>
<p class="draft">${esc(d1)}</p><p class="draft">${esc(d2)}</p><p class="draft">${esc(d3)}</p></div>
<div class="stack"><div class="section-head"><h2>업무 상태값</h2><span class="label">일이 흐르는 단계 후보</span></div>
${guide("값을 일이 진행되는 순서로 다시 놓아 봅니다. 결제 → 출고 → 배송완료처럼 이어지는 줄기와, 취소·반품처럼 빠지는 갈래를 나눕니다. 갈래 비율이 크면 문제 후보입니다.")}
${statusFields.length ? statusFields.map(({ e, f }) => { const max = f.dist[0][1]; return `<div class="card stack"><div class="row-between"><h3>${esc(e.ep.group)} · <span class="num">${esc(f.name)}</span></h3><span class="label">${esc(shortId(e.id))} · ${fmt(f.filled)}건</span></div><div>${f.dist.map(([v, n]) => `<div class="bar-row"><span class="small">${esc(v)}</span><div class="bar"><span style="width:${Math.max(2, Math.round((n / max) * 100))}%"></span></div><span class="small num right">${fmt(n)}건 · ${Math.round((n / f.filled) * 100)}%</span></div>`).join("")}</div></div>`; }).join("") : `<div class="empty"><h3>상태값을 찾지 못했습니다</h3><p class="small">값 종류가 적은 글자 칸이 없습니다.</p></div>`}</div>
<div class="stack"><div class="section-head"><h2>숫자 기준값</h2><span class="label">KPI의 출발점 후보</span></div>
${guide("지금의 숫자(Before)입니다. KPI는 이 숫자를 얼마로 바꾸겠다는 약속이므로 여기서 출발점을 고릅니다. 받은 쪽수 안의 값이라 전체 합계가 아닐 수 있습니다.")}
${moneyFields.length ? table(["어디", "칸", "합계", "평균", "가장 작은 값 ~ 큰 값"], moneyFields.map(({ e, f }) => `<tr><td>${esc(e.ep.group)} <span class="sub small">${esc(shortId(e.id))}</span></td><td class="num">${esc(f.name)}</td><td class="right num">${fmt(f.num.sum)}</td><td class="right num">${fmt(f.num.mean)}</td><td class="right num">${fmt(f.num.min)} ~ ${fmt(f.num.max)}</td></tr>`), [2, 3, 4]) : `<div class="empty"><h3>수량·금액·재고 칸이 없습니다</h3></div>`}</div>
<div class="stack"><div class="section-head"><h2>기간</h2><span class="label">데이터가 다루는 날짜 범위</span></div>
${(() => { const rows = okEnts.flatMap((e) => e.fields.filter((f) => f.date).map((f) => `<tr><td>${esc(shortId(e.id))}</td><td class="num">${esc(f.name)}</td><td class="num">${esc(f.date.min)}</td><td class="num">${esc(f.date.max)}</td></tr>`)); return rows.length ? table(["어디", "칸", "가장 이른 날", "가장 늦은 날"], rows) : `<div class="empty"><h3>날짜 칸이 없습니다</h3></div>`; })()}</div>
</section>`;

  // 1 기능 목록
  h += `<section class="tab-panel stack-lg">
${guide("묶음 이름이 곧 회사의 업무입니다. 정상은 볼 수 있는 기능, 호출 안 함·쓰기는 무언가를 바꾸는 기능(우리 자동화가 결국 누를 버튼 후보), 잠김은 아직 열리지 않은 기능입니다. 잠긴 기능이 언제 열리는지는 인터뷰 질문입니다.")}
${groups.map((gr) => `<div class="stack"><div class="section-head"><h2>${esc(gr)}</h2><span class="label">${ents.filter((e) => e.ep.group === gr).length}개</span></div>${table(["방식", "경로와 설명", "응답", "받은 건수", "데이터가 담긴 곳"], ents.filter((e) => e.ep.group === gr).map((e) => `<tr><td><span class="badge">${esc(e.ep.method === "FILE" ? "파일" : e.ep.method)}</span></td><td><span class="num">${esc(e.ep.path)}</span><br><span class="sub small">${esc(e.ep.desc || shortId(e.id))}</span></td><td>${[...new Map(e.pages.map((p) => [statusBadge(p), 1])).keys()].join(" ")}</td><td class="right num">${fmt(e.count)}건</td><td class="num small">${esc([...new Set(e.pages.map((p) => p.recordKey).filter(Boolean))].join(", ") || "-")}</td></tr>`), [3])}</div>`).join("")}
</section>`;

  // 2 데이터 연결
  h += `<section class="tab-panel stack-lg">
${guide("화살표는 가리킨다는 뜻입니다. 주문 → 고객이면 주문마다 어느 고객의 것인지 적혀 있습니다. 화살표가 많이 모이는 상자(흰 테두리)가 회사의 중심 데이터입니다. 겹침이 100%가 아니면 가리키는 대상이 없는 값이 있다는 뜻이고, 시스템이 따로 노는 신호입니다.")}
<div class="card stack graph-wrap"><p class="small sub">상자를 누르면 그 데이터의 앞 20건이 이 자리에 열립니다. 표의 칸 이름에 마우스를 올리면 그 칸의 뜻이 나옵니다.</p>${g.svg || g}<div id="pop" class="pop" role="dialog" aria-labelledby="pop-title" hidden></div></div>
${relations.length ? table(["출발", "칸", "가리키는 대상", "겹침", "판단"], relations.map((r) => `<tr><td>${esc(shortId(r.from))}</td><td class="num">${esc(r.field)}</td><td>${esc(shortId(r.to))}</td><td class="right num">${Math.round(r.ratio * 100)}% · ${fmt(r.hit)}개</td><td>${r.ratio < 1 ? '<span class="badge badge-warn">일부 끊김</span>' : '<span class="badge badge-ok">모두 이어짐</span>'}</td></tr>`), [3]) : ""}
</section>`;

  // 3 이상 신호
  const meaning = { "같은 뜻 다른 표기": "부서나 사람마다 입력 방식이 다름", "음수": "시스템 숫자와 실제가 어긋남", "연결이 끊긴 값": "시스템이 나뉘어 데이터가 흩어짐", "빈 값이 많음": "채울 사람이 정해지지 않음", "형식이 섞임": "입력하는 곳이 여러 군데", "id 중복": "같은 건이 두 번 등록됨" };
  h += `<section class="tab-panel stack-lg">
${guide("이상 신호는 고객이 말하지 않은 진짜 문제의 단서입니다. 현장에서 흔히 뜻하는 것을 함께 적었습니다. 질문 후보는 인터뷰에서 그대로 읽어도 되는 문장입니다. 업무 영향이 큰 것 두세 개만 고릅니다.")}
${flags.length ? table(["어디 · 칸", "신호", "내용", "현장에서 흔히 뜻하는 것", "인터뷰 질문 후보"], flags.map((f) => `<tr><td>${esc(shortId(f.where))}<br><span class="num small sub">${esc(f.field)}</span></td><td><span class="badge ${f.kind.startsWith("응답 403") ? "badge-warn" : "badge-danger"}">${esc(f.kind)}</span></td><td class="small">${esc(f.detail)}</td><td class="small sub">${esc(meaning[f.kind] || (f.kind.startsWith("응답 403") ? "권한이나 일정 문제" : "확인 필요"))}</td><td>${esc(f.ask)}</td></tr>`)) : `<div class="empty"><h3>눈에 띄는 신호가 없습니다</h3></div>`}
</section>`;

  // 4 필드 상세
  h += `<section class="tab-panel stack">
${guide("사전처럼 쓰는 탭입니다. 궁금한 칸이 생기면 그때 펼쳐 봅니다. 상태값 표시가 붙은 칸은 일의 단계를, id 표시가 붙은 칸은 다른 데이터와의 연결을 뜻합니다.")}
${okEnts.map((e) => `<details class="card stack"><summary><strong>${esc(e.ep.group)} · ${esc(shortId(e.id))}</strong> <span class="sub small num">${fmt(e.count)}건 · 칸 ${e.fields.length}개${e.key ? ` · 대표 id ${esc(e.key)}` : ""}</span></summary>${table(["칸", "형식", "채워진 비율", "값 종류", "예시나 분포"], e.fields.map((f) => `<tr><td class="num">${esc(f.name)} ${f.isKey ? '<span class="badge">id</span>' : ""}${f.isStatus ? ' <span class="badge badge-accent">상태값</span>' : ""}</td><td class="small">${esc(Object.keys(f.types).join(", ") || "-")}</td><td class="right num">${Math.round((f.filled / (f.total || 1)) * 100)}%</td><td class="right num">${fmt(f.distinct)}개</td><td class="small">${f.dist ? f.dist.map(([v, n]) => `<span class="badge chip">${esc(v)} ${n}</span>`).join("") : f.num ? `<span class="num">${fmt(f.num.min)} ~ ${fmt(f.num.max)}</span>` : f.date ? `<span class="num">${esc(f.date.min)} ~ ${esc(f.date.max)}</span>` : f.examples.map((x) => `<span class="num sub">${esc(String(x).slice(0, 40))}</span>`).join(" · ")}</td></tr>`), [2, 3])}</details>`).join("") || `<div class="empty"><h3>데이터가 나온 기능이 없습니다</h3></div>`}
</section>`;

  // 5 미리보기
  h += `<section class="tab-panel stack">
${guide("실제 데이터 앞 20건입니다. 칸 이름에 마우스를 올리면 그 칸의 뜻과 데이터로 확인한 사실이 나옵니다. 밑줄 친 값에 올리면 그 값의 뜻이 나옵니다. 전체 원본은 _explore/raw 폴더에 있습니다.")}
${okEnts.map((e) => `<details class="card stack pv" data-id="${esc(e.id)}"><summary><strong>${esc(e.ep.group)} · ${esc(shortId(e.id))}</strong> <span class="sub small num">앞 ${Math.min(20, e.count)}건 · 칸 ${e.columns.length}개</span></summary><div class="pv-body"></div></details>`).join("")}
</section>`;

  const blob = JSON.stringify(buildData(ents, relations, meta.notes)).replace(/</g, "\\u003c");
  h += `</main><div id="tip" role="tooltip"></div><script type="application/json" id="data">${blob}</script><script>
const D=JSON.parse(document.getElementById("data").textContent);
const E=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.remove("is-active"));b.classList.add("is-active");document.querySelectorAll(".tab-panel").forEach((s,i)=>s.classList.toggle("is-on",i===+b.dataset.t));scrollTo(0,0);closePop()});
function tableHTML(id){const t=D[id];if(!t)return '<div class="empty"><h3>데이터가 없습니다</h3></div>';
 const head=t.cols.map(c=>'<th tabindex="0" data-id="'+E(id)+'" data-col="'+E(c)+'">'+E(c)+'</th>').join("");
 const body=t.rows.map(r=>'<tr>'+r.map((v,i)=>{const vi=t.info[t.cols[i]].values;const has=vi&&v!==""&&vi[v]!==undefined;return '<td class="small'+(has?' has-v':'')+'"'+(has?' tabindex="0" data-id="'+E(id)+'" data-col="'+E(t.cols[i])+'" data-v="'+E(v)+'"':'')+'>'+E(v)+'</td>'}).join("")+'</tr>').join("");
 return '<div class="table-wrap"><table class="table"><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table></div>'}
let lastNode=null;
function pick(id){const t=D[id];const p=document.getElementById("pop");if(!t)return;
 lastNode=document.querySelector('.gnode[data-id="'+CSS.escape(id)+'"]');
 p.innerHTML='<div class="row-between"><div class="row"><h3 id="pop-title">'+E(t.title)+' <span class="sub">· '+E(t.group)+'</span></h3><span class="label num">전체 '+t.count.toLocaleString("ko-KR")+'건 중 앞 '+t.rows.length+'건 · 칸 '+t.cols.length+'개</span></div><button class="btn btn-ghost" id="pop-close">도식으로 돌아가기</button></div>'+tableHTML(id);
 p.hidden=false;document.getElementById("pop-close").onclick=closePop;document.getElementById("pop-close").focus()}
function closePop(){const p=document.getElementById("pop");if(p.hidden)return;p.hidden=true;p.innerHTML="";hide();if(lastNode)lastNode.focus()}
document.addEventListener("keydown",e=>{if(e.key==="Escape")closePop()});
document.querySelectorAll(".gnode").forEach(g=>{g.onclick=()=>pick(g.dataset.id);g.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();pick(g.dataset.id)}}});
document.querySelectorAll("details.pv").forEach(d=>d.addEventListener("toggle",()=>{const b=d.querySelector(".pv-body");if(d.open&&!b.innerHTML)b.innerHTML=tableHTML(d.dataset.id)}));
const tip=document.getElementById("tip");
function tipHTML(el){const t=D[el.dataset.id];if(!t)return"";const i=t.info[el.dataset.col];if(!i)return"";
 if(el.dataset.v!==undefined){return '<strong class="num">'+E(el.dataset.col)+' = '+E(el.dataset.v)+'</strong><p>'+E(i.values[el.dataset.v])+'</p><p class="label">Claude 해석</p>'}
 return '<strong class="num">'+E(el.dataset.col)+'</strong><p>'+E(i.meaning)+'</p><p class="label">'+E(i.source)+'</p>'+(i.facts.length?'<ul>'+i.facts.map(f=>'<li>'+E(f)+'</li>').join("")+'</ul>':'')+(i.values?'<p class="label">값의 뜻: '+Object.entries(i.values).slice(0,6).map(([k,v])=>E(k)+' = '+E(v)).join(" · ")+'</p>':'')}
function show(el){const h=tipHTML(el);if(!h)return;tip.innerHTML=h;tip.style.display="block";const r=el.getBoundingClientRect();const w=tip.offsetWidth,hh=tip.offsetHeight;let x=Math.min(r.left,innerWidth-w-12),y=r.bottom+8;if(y+hh>innerHeight-8)y=r.top-hh-8;tip.style.left=Math.max(8,x)+"px";tip.style.top=Math.max(8,y)+"px"}
function hide(){tip.style.display="none"}
document.addEventListener("mouseover",e=>{const el=e.target.closest("th[data-col],td[data-v]");if(el)show(el)});
document.addEventListener("mouseout",e=>{if(e.target.closest("th[data-col],td[data-v]"))hide()});
document.addEventListener("focusin",e=>{const el=e.target.closest("th[data-col],td[data-v]");if(el)show(el)});
document.addEventListener("focusout",hide);addEventListener("scroll",hide,true);
</script></body></html>`;
  return h;
}

// ───────── 실행 ─────────
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  let results = {};
  const cache = path.join(OUT, "results.json");
  if (REPORT_ONLY) {
    if (!fs.existsSync(cache)) { console.error(`${cache}가 없습니다. 먼저 --plan으로 호출하세요.`); process.exit(1); }
    results = JSON.parse(fs.readFileSync(cache, "utf8"));
    calls = results.__calls || 0; delete results.__calls;
  } else if (PLAN_FILE) {
    const plan = JSON.parse(fs.readFileSync(PLAN_FILE, "utf8"));
    log(`탐색 시작: 간격 ${DELAY}ms, 최대 ${MAX_CALLS}번, 목록당 최대 ${MAX_PAGES}쪽`);
    results = await crawl(plan);
    fs.writeFileSync(cache, JSON.stringify({ __calls: calls, ...results }));
  }
  const csvTables = CSV_FILES.map((f) => ({ id: `파일:${path.basename(f)}`, file: f, records: parseCSV(fs.readFileSync(f, "utf8")) }));
  if (!Object.keys(results).length && !csvTables.length) { console.error("--plan 또는 --csv 가 필요합니다."); process.exit(1); }

  const a = analyze(results, csvTables);
  const notesFile = path.join(OUT, "columns.json");
  let notes = null;
  if (fs.existsSync(notesFile)) { try { notes = JSON.parse(fs.readFileSync(notesFile, "utf8")); log(`칸 해석 읽음: ${notesFile}`); } catch (e) { log(`columns.json을 읽지 못했습니다: ${e.message}`); } }
  const meta = { when: new Date().toLocaleString("ko-KR", { hour12: false }), calls, notes };
  fs.writeFileSync(path.join(OUT, "report.html"), report(a, meta));
  const summary = {
    when: meta.when, calls,
    endpoints: a.ents.map((e) => ({ id: e.id, group: e.ep.group, method: e.ep.method, path: e.ep.path, desc: e.ep.desc, statuses: e.pages.map((p) => p.skipped || p.status || p.error), count: e.count, key: e.key,
      fields: e.fields.map((f) => ({ name: f.name, types: f.types, filled: `${f.filled}/${f.total}`, distinct: f.distinct, dist: f.dist, num: f.num, date: f.date, examples: f.dist ? undefined : f.examples.map((x) => String(x).slice(0, 40)) })) })),
    relations: a.relations, flags: a.flags,
  };
  fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify(summary, null, 2));
  // Claude가 칸의 뜻을 채울 빈 틀. 채운 뒤 columns.json으로 저장하고 --report-only로 다시 만든다.
  const tmpl = {};
  for (const e of a.ents.filter((x) => x.count)) tmpl[e.id] = Object.fromEntries(e.columns.map((c) => { const f = e.fields.find((x) => x.name === c); return [c, f?.dist ? { meaning: "", values: Object.fromEntries(f.dist.map(([v]) => [v, ""])) } : { meaning: "" }]; }));
  fs.writeFileSync(path.join(OUT, "columns.template.json"), JSON.stringify(tmpl, null, 2));
  log(`\n완료: 호출 ${calls}번 · 기능 ${a.ents.length}개 · 연결 ${a.relations.length}개 · 이상 신호 ${a.flags.length}개`);
  log(`보고서: ${path.join(OUT, "report.html")}`);
  log(`요약(Claude가 읽는 용): ${path.join(OUT, "summary.json")}`);
})().catch((e) => { console.error("실패:", e.message); process.exit(1); });
