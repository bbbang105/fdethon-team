// 운영 에이전트의 출발점. 마지막 확정 때 업무를 인계하면 이 프로그램이 팀 자리에서 인계 후 4개 시즌을 운영한다. Node 18+
// 문서의 정책은 API에서 levers, 상품별 조치는 actions, 서류함은 inbox, 기록은 records, 턴은 round다.
//   node agent.mjs past [시즌 id …]   (팀 코드·주소는 .env(위 폴더까지 찾는다)에서 읽는다. 팀 코드를 명령줄에 붙여 실행하지 않는다: 같은 컴퓨터의 프로세스 목록에 보인다)
//       읽을 수 있는 지난 시즌에 앞서 넣은 기록·정책·상품별 조치를 지우고 1턴으로 되돌린 뒤 세 턴을 마치고 검증 결과를 찍는다(기록 종류마다 틀림을 뺀 비율, 세 줄의 낱말(이익 · 비슷 · 손해)과 뒤 두 줄의 금액, 상품별 조치 종류마다의 금액, 결과 칸, 리오더가 들어온 날)
//       검증은 처음 보는 입력에만 횟수를 쓴다(시즌마다 정해진 횟수). 같은 입력이면 저장된 결과가 온다. 검증을 다 쓴 시즌은 아무것도 바꾸지 않고 건너뛴다
//       시즌 id를 적으면 그 시즌만 실행한다(예: node agent.mjs past s25)
//   node agent.mjs dry <입력 파일>
//       서버 없이 handle을 한 번 불러 양식을 검사한다(아무것도 보내지 않는다). 견본 입력은 키트의 practice-data/handle-input-sample.json이다
//       (starter 폴더에서: node agent.mjs dry ../practice-data/handle-input-sample.json)
//   node agent.mjs go [--keep]
//       --keep: 끝나지 않은 채 죽거나 멈추면 잠깐 쉬고 스스로 다시 켠다(다시 켜면 서버의 지금 턴부터 잇는다). 다 끝났거나, 팀 코드·연동 키가 틀렸거나, 소스가 바뀌었으면 다시 켜지 않는다
//       따로 연 터미널 창에서 켠다: AI 코딩 프로그램의 배경 작업으로 켜면 그 프로그램이 정리할 때 --keep까지 꺼진다
//       마지막 확정 때 인계한 뒤에는 코드를 고치지 않는다. 멈추면 같은 코드로 다시 켜기만 한다
//       인계 후 시뮬레이션이 열릴 때까지 기다렸다가 시즌마다 세 턴을 마치고 끝난다. 마지막 확정 전에 켜 둔다
//       멈춰서 다시 켜면 서버에 지금 턴을 물어 거기서부터 잇는다. 끝난 시즌과 닫힌 턴은 다시 하지 않는다
//       팀 코드가 틀렸거나 연동 키가 없으면, 시뮬레이션이 이미 끝났으면 기다리지 않고 멈춘다
// 턴 하나: 상태·상품·서류를 읽는다 → handle → 양식 검사 → 기록·정책·조치를 넣는다 → 「다음 턴으로」. 마지막 턴 뒤 그 시즌이 끝난다
// 고칠 곳은 handle 하나다. 지금은 아무것도 넣지 않는다.
// 서버가 몰리거나 응답이 없으면 읽기든 쓰기든 같은 법으로 기다린다: 쓰기는 같은 요청 id로 다시 보내고, 읽기는 다시 읽는다(go는 그 시즌의 몫까지: 남은 시간 ÷ 남은 시즌 수, past는 1분).
// 끝내 읽지 못하면 그 시즌을 멈추고(「읽지 못함」), 끝내 들어갔는지 모르면 그 턴을 닫지 않고 그 시즌을 멈춘다(「넣지 못함」). 다시 켜면 서버의 지금 턴부터 잇는다.
// go는 다른 시즌을 다 진행한 뒤 시간이 남으면 멈춘 시즌을 서버의 지금 턴부터 스스로 한 번 더 잇는다. 끝난 시즌과 닫힌 시즌, 코드가 바뀌었거나 시간이 끝나 멈춘 시즌만 잇지 않는다
// 끝에 시즌 × 턴마다 「들어감 · 거절 · 승인 없음」 건수와 상태를 찍는다. 모든 시즌이 「끝남」 「이미 끝남」 「닫혀 건너뜀」일 때만 0으로 끝난다
//   「닫혀 건너뜀」은 시뮬레이션이 닫혀 남은 턴을 하지 못한 시즌이다. 0이어도 열두 턴을 다 했다는 뜻은 아니다
// handle이 넘긴 memory는 이 파일과 같은 폴더의 .strata-state.json(STRATA_STATE로 바꿀 수 있다)에 시즌과 턴마다 적어 둔다. 다시 켜도 이어진다. 지워도 된다.
//   접속 주소·팀·판마다 따로 적는다(팀 코드나 주소를 바꿔 같은 폴더에서 돌려도 다른 팀의 것을 쓰지 않는다)
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import "./env.mjs";
import { Strata } from "./strata.mjs";

const SOURCES = ["agent.mjs", "strata.mjs", "env.mjs"]; // 이 프로그램을 이루는 소스 파일. 파일을 나눴으면 여기에 더한다(호출마다 싣는 해시에 든다)
const TABLES = ["cash_daily"]; // handle이 볼 그 시즌의 표 이름. 예: ["sales_daily"]. 표 목록은 client.yearTables(id). 턴마다 다시 읽는다
const POLL_MS = 5000; // go: 인계 후 시뮬레이션이 열렸는지 다시 묻는 간격
const POLL_TIMEOUT_MS = 8000; // go: 열렸는지 묻는 요청 하나를 기다리는 최대 시간(넘으면 끊고 다음 차례에 다시 묻는다)
const PAGE_ROWS = 5000; // 표를 한 번에 받는 행 수
const BATCH = 400; // 기록과 상품별 조치를 한 번에 보내는 건수(서버 한도. 이번 시즌의 /api/actions는 200건이다)
const REASON_MAX = 300; // 상품별 조치에 남기는 변경 사유(reason)의 길이 한도(서버 한도)
const HANDLE_MS = Number(process.env.STRATA_HANDLE_MS) || 120_000; // 턴 하나의 handle을 기다리는 최대 시간
const WRITE_RESERVE_MS = 8_000; // go: 턴마다 handle 뒤에 넣고 「다음 턴으로」를 부를 시간으로 남겨 두는 몫
const MIN_HANDLE_MS = 1000;
const DROP_SHOWN = 5; // 형식이 틀려 뺀 기록을 몇 건까지 하나씩 적을지
const RESEND_MS = 60_000; // 닫히는 때가 없을 때(past) 서버가 답하지 않는 읽기·쓰기를 다시 해 보는 시간. go에서는 그 시즌의 몫(남은 시간 ÷ 남은 시즌 수)까지 다시 하고, 시간이 남으면 끝에 한 번 더 잇는다
const RESEND_WAIT_MS = 5000; // 다시 하기 사이에 쉬는 시간의 위쪽 끝(1초, 2초, …로 늘린다)
// 한 팀은 한 번에 에이전트 하나(서버가 실행 id x-agent-run으로 가린다). 인계 후 시즌은 다른 노트북에서 이 팀의 에이전트가 돌고 있으면 남은 시즌도 돌리지 않고 멈춘다.
// 지난 시즌은 시즌마다 한 노트북이라, 다른 노트북이 그 시즌을 검증 중이면 그 시즌만 건너뛴다
const ELSEWHERE = "AGENT_ELSEWHERE";
const ELSEWHERE_ROW = "다른 노트북";
// 서버가 기다릴 초를 주지 않을 때의 값(서버의 실행 자리 유지 시간과 같은 90초). 한 실행에서 한 번만 기다린다
const ELSEWHERE_WAIT_S = 90;
const elsewhereWaited = { done: false };
const ELSEWHERE_LINE = "다른 노트북에서 이 팀의 운영 에이전트가 실행 중이므로 중단합니다. 한 팀은 한 번에 에이전트 하나만 실행할 수 있습니다. 이 노트북에서 실행하려면 다른 노트북의 에이전트를 끄고 잠시 후 다시 실행해 주세요";
// 지난 시즌 검증(past)에서 막혔을 때: 돌고 있는 에이전트를 끄라고 하지 않는다(그 노트북이 인계 후 시즌을 돌리는 중일 수 있다). 까닭은 바로 위 줄의 서버 말
const PAST_ELSEWHERE_LINE = (id) => `${id}: 다른 노트북이 이 팀의 실행을 잡고 있어 이 시즌을 건너뜁니다. 까닭은 바로 위 줄에 있습니다`;
const STOP_STATUS = new Set([401, 403]); // go: 기다려도 풀리지 않는 거절(팀 코드, 연동 키)
const MOVED = new Set(["ROUND_MISMATCH", "SEASON_DONE", "GENERATION_MISMATCH", "ROUND_CLOSED"]); // 서버의 턴(세대·번호)이 보낸 것과 다르거나 그 턴이 이미 닫혔다. 넣던 것을 멈추고 서버의 턴을 다시 읽는다(RULES_CHANGED는 운영 수칙 저장에만 오고 스타터는 운영 수칙을 저장하지 않는다)
const DEFAULT_STATE = fileURLToPath(new URL(".strata-state.json", import.meta.url));

/**
 * 턴 하나에 받은 것을 보고 무엇을 넣을지 정한다. 시즌마다 세 번 불린다(1턴은 시즌 첫날, 2턴과 3턴은 round.day일째).
 * 받은 것만 보고, 받은 것을 고치지 않는다. 그래야 서류만 넣어 시험할 수 있다.
 *   round   지금 턴 { index, day, of, next_day, done }. index는 0부터, day는 이 턴의 날, of는 턴 수, next_day는 다음 턴의 날(마지막 턴이면 null)
 *   state   GET /years/:id/state. 그날 회사 전체의 숫자(signals. 결과는 실제 값, 계약 조건은 장부 값 + 우리 기록)와 조건(terms), 마지막 확정 때 남긴 정책 가운데 인계 뒤 고칠 수 없는 것(left_policy),
 *           마지막 확정 때 남긴 상품별 조치와 변경 사유(day_actions. 인계 후 시즌으로 이어지지 않는다), 넣을 수 있는 정책과 지금 값(levers. 인계 때 회사 기본값에서 시작한다), 그 값을 정하는 곳(lever_from: tool·rule·company. 인계 후 시즌에 운영 수칙이 정하는 정책은 값이 null), 넣을 수 있는 상품별 조치(actions).
 *           지난 시즌이면 그때 회사가 한 일(did)과 그때의 손익(outcome), 그 시즌을 공장마다 묶은 기록(factories: 공장 일수, 시즌 중 정기 리오더와 그 가운데 시즌 안에 들어온 장수·처음 들어온 날, 시즌 끝 남은 재고·재고 평가손)도 있다
 *   skus    GET /years/:id/skus. 상품별 재고, 검품 대기, 최근 7일 판매, 리드타임, MOQ, 가격, 원가 등
 *   base    GET /skus. 이번 시즌 첫날의 상품별 상태(같은 칸). 그 시즌의 상품이 평소와 어떻게 다른지 견줄 때 쓴다
 *   tables  { 표 이름: 행 배열 }. 위 TABLES에 적은 표만 온다
 *   inbox   GET /years/:id/inbox. 지금 턴까지 온 서류 전부(docs: [{ id, from, subject, body, round }])와 기록 양식(forms).
 *           지난 시즌이면 그때 담당자가 손으로 넣은 기록(staff_records)도 지금 턴까지 온다
 *   fresh   inbox.docs 가운데 이 턴에 새로 온 서류(round가 지금 턴인 것). 앞 턴에 읽은 서류를 다시 읽지 않으려면 이것만 읽는다
 *   memory  앞 턴의 handle이 돌려준 memory. 1턴에는 null이다
 * 1턴과 2·3턴은 받는 것이 다르다.
 *   1턴    시즌을 앞두고 쌓인 서류(인계 후 시즌은 90건쯤)와 시즌 첫날의 회사
 *   2·3턴  그 사이 새로 온 서류(협찬 일정 공문·판매 급증 알림·패킹리스트·고객 상담)와 그 턴의 날 전날까지 흘러간 회사
 * 회사는 시즌마다 하나다. 숫자는 세 가지로 온다.
 *   결과(판매, 재고, 검품 대기와 검품 처리량, 들어온 물건, 돈)는 그 턴의 날 전날까지 실제로 난 값이다. 인계 후 시즌에는 앞 턴에 넣은 정책과 조치가 회사에 한 일이 여기 보인다
 *   회사 시스템의 칸(ERP의 공장 납기와 그 납기로 셈한 입고 예정일(skus의 on_order[].ship_date), 계약 조건의 검품 조 단가와 리오더 회의 비용)은 장부 값에 우리가 넣은 기록을 더한 값이다.
 *     state.terms와 state.signals가 같은 값을 준다. 운영 수칙도 이 숫자로 판정한다(계약 조건을 기록하지 않으면 장부 값으로 판단한다)
 *   서류는 그 턴까지 온 것이다
 * 지난 시즌은 이미 일어난 일의 기록이다. 2·3턴의 회사는 그때 회사가 실제로 한 운영으로 흘러간 회사이고, 우리가 넣은 것으로 흘러가지 않는다.
 *   우리가 넣은 것은 검증으로 돌려받는다(우리가 건 조치 값은 skus의 overrides에 보인다)
 * 날짜는 모두 그 시즌의 해로 나온다(서류, tables, skus의 입고 예정일, 넣는 기록). tables는 지금 턴의 날 전날까지 있다.
 * 돌려주는 것: { records, levers, actions, handoffs, memory }
 *   records  [{ doc_id, type, ...칸 }]. 서류를 읽어 회사 시스템에 넣을 기록. 맞게 넣은 기록이 서류 처리 점수가 된다(평소 서류와 평소와 다른 서류 두 묶음으로 센다).
 *            틀리게 넣은 기록은 맞은 기록만큼 깎인다. 넣지 않은 자리는 턴이 닫힐 때 담당자가 평소대로 넣고, 담당자가 넣은 기록은 맞든 틀리든 이 팀의 기록으로 세지 않는다
 *   levers   { 정책 key: 값 }. 정책(회사 전체에 거는 값). 같은 정책을 운영 수칙도 정했으면 여기 값이 쓰인다
 *   actions  [{ type, sku_id, value, reason }]. 상품별 조치(상품 하나에 거는 값). 운영 수칙으로는 넣을 수 없고 운영 에이전트만 넣는다.
 *            reason은 그 조치의 변경 사유(선택, 300자까지)이다. 예선 점수에는 쓰지 않는다. 운영 로그에 남아, 결선에서 결과 전에 남긴 근거로 심사와 배역이 읽는다
 *   handoffs [{ doc_id, owner, records?, note? }]. 선택. 자신 없는 서류를 담당자(owner = 직원 key, GET /api/chat/people)에게 넘긴다. records는 메모: 그 서류에서 아는 칸만 적은 기록
 *            [{ type, …아는 칸 }]. 맞는 담당이 그 턴에 받을 수 있는 만큼(담당자 한 사람이 한 턴에 받는 건수까지, 넘겨받은 차례대로) 메모의 칸은 메모대로, 나머지 칸은 담당자가 읽은 대로(담당자가 비웠을 자리면 메모의 칸만) 넣고 그 기록은 이 팀의 기록으로 센다.
 *            담당이 아니거나 담당자 한도를 넘었거나 메모가 없으면(식별 칸만 있고 값 칸이 없는 메모도) 담당자가 평소대로 넣는다(넘기지 않은 것과 같다). 맞는 담당이었는지는 결과 공개 뒤 운영 로그에서 본다
 *   memory   다음 턴의 handle에 넘길 것(JSON으로 적을 수 있는 값). 빼면 받은 memory가 그대로 넘어간다
 * 정책과 조치는 넣은 턴의 날부터 적용된다. 1턴에 넣은 것은 시즌 첫날부터, 2턴에 넣은 것은 그 턴의 날부터다.
 * 「다음 턴으로」 넘어간 뒤에는 그 턴에 넣은 정책과 조치를 고칠 수 없다. 다음 턴에서 같은 정책이나 같은 상품의 같은 조치에 새 값을 걸 수는 있다(그 값은 그날부터 적용된다).
 * 기록은 그 서류가 온 턴 안에서만 넣고, 고치고, 지운다. 같은 자리에 다시 넣으면 마지막 것이 남는다.
 *   앞 턴에 온 서류의 기록은 서버가 받지 않는다(오류로 멈추지 않고 응답의 rejected에 closed: true로 온다). 여기서는 거절로 세지 않고 「닫힌 서류」로 따로 센다(그 턴은 끝남)
 * records, levers, actions는 늘 다 적는다. 넣을 것이 없으면 빈 값([] 또는 {})이다. 하나라도 빠지면 「판단 실패」다.
 * 서류를 모델에게 읽히려면 handle을 비동기 함수로 바꾼다(프로그램이 기다린다). 둘째 인자 { signal, deadline }의 deadline은 이 handle의 마감 절대 시각(Date.now()와 같은 밀리초)이다.
 * signal은 run을 다른 프로그램에서 불러 handle을 같은 스레드에서 부를 때
 *   시간 한도에 끊기므로 모델 호출에 넘겨 둔다. node agent.mjs에서는 시간 한도를 넘기면 스레드째 끝낸다(signal은 끊기지 않는다).
 *   node agent.mjs로 돌리면 handle은 별도 워커 스레드(Worker)에서 실행된다(턴마다 새로 시작한다). 그래서 이 파일의 다른 변수에 미리 넣어 둔 값은 handle에서 보이지 않는다. 필요한 것은 handle 안에서 읽거나 memory로 넘긴다.
 *   턴 하나에 HANDLE_MS(go에서는 시뮬레이션이 닫히는 때까지 남은 시간을 남은 턴 수로 나눈 몫)를 넘기면 그 스레드를 끝낸다(동기 계산도 멈춘다).
 * handle이 실패하거나, 돌려준 것이 공개된 양식(inbox.forms, GET /api/definitions)에 맞지 않거나(return을 빠뜨린 undefined, doc_id·type이 없는 기록 포함. 칸 형식만 틀린 기록은 그 기록만 빼고 넣는다), 시간을 넘기면 「판단 실패」다.
 *   그 턴에는 아무것도 넣지 않고 다음 턴으로 넘어간다(멈춰 서 있으면 뒤 턴까지 잃는다). 양식만 본다. 값이 맞는지는 보지 않는다.
 */
export function handle({ round, state, skus, base, tables, inbox, fresh, memory, defs }) {
  // ── 칠가이클럽 운영 에이전트 ──
  // 원칙: 확실한 기록만 넣는다(틀리면 −1, 비우면 담당자가 넣고 0). 서류 한 건이 깨져도 그 서류만 건너뛴다.
  // 조치는 담당자에게 약속한 대로만: 잔고 확인 뒤 리오더(석영모), 수량은 상품별로만(석영모), 검품 조는 대기 12,000장 초과일 때만(이도겸), 예약 배송은 걸지 않는다.
  const seen = new Set(memory?.seen ?? []);
  const mem = { seen: [...new Set([...seen, ...inbox.docs.map((d) => d.id)])], exposures: [...(memory?.exposures ?? [])], reordered: { ...(memory?.reordered ?? {}) }, skipped: [] };
  const records = [], levers = {}, actions = [];

  // ── 공통 도구 ──
  const norm = (s) => String(s ?? "").replace(/[\s·\-_/()]+/g, "").toLowerCase();
  const startDate = new Date(`${state?.year?.start ?? "2026-12-05"}T00:00:00Z`);
  const DAY = 86400000;
  const iso = (d) => d.toISOString().slice(0, 10);
  const today = new Date(startDate.getTime() + (round?.day ?? 0) * DAY);
  const SEASON_DAYS = state?.season_days ?? 117;
  // 해가 없는 날짜는 시즌 첫날에 가장 가까운 해로 채운다(시즌 전 9~11월 서류는 첫날의 해, 1~3월은 다음 해)
  const fillDate = (y, m, d) => {
    m = Number(m); d = Number(d);
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const mk = (yy) => new Date(Date.UTC(yy, m - 1, d));
    let out;
    if (y) out = mk(Number(y));
    else {
      const y0 = startDate.getUTCFullYear();
      out = [y0 - 1, y0, y0 + 1].map(mk).sort((a, b) => Math.abs(a - startDate) - Math.abs(b - startDate))[0];
    }
    return out.getUTCMonth() === m - 1 ? out : null;
  };
  const DATE_RE = /(?:(20\d{2})\s*[.\-/년]\s*)?(\d{1,2})\s*(?:[.\-/]|월\s*)\s*(\d{1,2})\s*일?/;
  const dateIn = (text) => { const m = String(text).match(DATE_RE); return m ? fillDate(m[1], m[2], m[3]) : null; };

  // ── 품번 맞추기: 공장·매장이 부르는 이름 → 상품 이름(25FW 담당자 기록과 패킹리스트로 맞춘 것) ──
  const FACTORY = [["ningbo", /성화|盛华/], ["qingdao", /운석|云石/], ["suzhou", /금운|锦云/], ["rowell", /로웰/], ["solbit", /솔빛/], ["moara", /모아라/], ["tanloc", /탄록|Tan Loc/i]];
  const ALIAS = {
    ningbo: { 로고니트: "로고 인타르시아 니트", 면니트: "에센셜 코튼 니트", 눈꽃니트: "노르딕 자카드 니트", 조끼: "케이블 니트 베스트", 울비니: "울 블렌드 비니", 숄칼라: "숄칼라 니트 풀오버", 카라니트: "니트 폴로", 니트후드: "니트 후드 집업", 반집업: "하프집업 니트", "램스울 라운드": "램스울 크루넥 니트", 집업가디건: "풀집업 니트 카디건", 꽈배기니트: "오버핏 케이블 니트", 목도리: "케이블 머플러", 모헤어: "모헤어 터치 니트" },
    qingdao: { 숏패딩: "웰론 숏 패딩", 항공점퍼: "MA-1 점퍼", 후리스: "플리스 집업 재킷", 워크자켓: "워크 초어 재킷", 건빵바지: "나일론 투턱 카고 팬츠", 골덴바지: "코듀로이 와이드 팬츠", 야구모자: "로고 볼캡", 체크남방: "헤비 플란넬 셔츠", 뽀글이: "하이넥 보아 플리스", 조끼: "경량 다운 베스트" },
    suzhou: { 싱글코트: "오버핏 싱글 코트", 블루종: "울 블렌드 블루종", 세무자켓: "스웨이드 트러커 재킷", 맥코트: "발마칸 코트", 야구점퍼: "울 바시티 재킷", 기지바지: "울 블렌드 슬랙스" },
    rowell: { 반팔: "에센셜 헤비 티", 바람막이: "집업 코치 재킷", 로고맨투맨: "로고 스웻셔츠", 후드티: "헤비웨이트 후디", 그래픽긴팔: "그래픽 롱슬리브 티", 추리닝: "와이드 스웻 팬츠", 반집업: "하프집업 스웻" },
    solbit: { 면바지: "와이드 치노 팬츠", 맨투맨: "에센셜 스웻셔츠", 건빵바지: "와이드 카고 팬츠", 피그먼트후드집업: "피그먼트 후드 집업" },
    moara: { 청자켓: "데님 트러커 재킷", 카펜터: "카펜터 데님 팬츠", 와플: "와플 니트 롱슬리브", 청바지: "와이드 데님 팬츠" },
    tanloc: {},
  };
  const NOT_GLOBAL = new Set(); // 「맨투맨」은 에센셜 스웻셔츠(21FW 검증으로 확인), 로고 스웻셔츠는 「로고맨투맨」
  const byName = new Map(skus.map((s) => [norm(s.name), s]));
  const bySku = new Map(skus.map((s) => [s.sku_id, s]));
  // 공장을 모를 때 쓰는 이름표: 한 이름이 두 상품을 가리키면(조끼, 건빵바지) 뺀다
  const globalAlias = new Map();
  for (const f of Object.values(ALIAS)) for (const [a, n] of Object.entries(f)) { const k = norm(a); if (!globalAlias.has(k)) globalAlias.set(k, new Set()); globalAlias.get(k).add(n); }
  const names = []; // [정규화한 이름, sku]
  for (const [k, s] of byName) names.push([k, s]);
  for (const [k, set] of globalAlias) if (set.size === 1 && !NOT_GLOBAL.has(k)) { const s = byName.get(norm([...set][0])); if (s && !byName.has(k)) names.push([k, s]); }
  names.sort((a, b) => b[0].length - a[0].length);
  const factoryOf = (doc) => { const t = `${doc.from} ${doc.subject} ${doc.body.slice(0, 200)}`; const hit = FACTORY.filter(([, re]) => re.test(t)); return hit.length === 1 ? hit[0][0] : null; };
  // 공장 서류의 품명 → 상품(공장 이름표 → 정식 이름 → STR-OT001 같은 스타일 번호)
  const skuOfFactoryName = (name, factory) => {
    const k = norm(name);
    const viaAlias = factory && Object.entries(ALIAS[factory] ?? {}).find(([a]) => norm(a) === k);
    if (viaAlias) return byName.get(norm(viaAlias[1])) ?? null;
    if (byName.has(k)) return byName.get(k);
    const st = String(name).match(/STR-?([A-Z]{2})(\d{3})/i);
    if (st) { const hit = skus.filter((s) => s.sku_id.toUpperCase().endsWith(`${st[1].toUpperCase()}${st[2]}`)); return hit.length === 1 ? hit[0] : null; }
    return null;
  };
  // 상담 티켓의 「상품」 칸(이름 + 색 + 사이즈): 이름으로 시작하는 가장 긴 것 하나
  const skuOfPrefix = (text) => { const k = norm(text); if (!k) return null; const hit = names.find(([n]) => k.startsWith(n)); return hit ? hit[1] : null; };
  // 글 안에 나온 상품 전부(긴 이름부터 찾아 지우며 센다)
  const skusInText = (text) => { let k = norm(text); const out = new Map(); for (const [n, s] of names) { if (n.length >= 2 && k.includes(n)) { out.set(s.sku_id, s); k = k.split(n).join("□"); } } return [...out.values()]; };

  // ── 서류 종류별 읽기 ──
  const CARTON = (s) => (s.category === "아우터" ? 12 : 40); // 25FW 패킹리스트 44건에서 역산: 아우터 12장, 그 밖 40장
  const readPacking = (doc) => {
    const lines = doc.body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let boxes = 0, shortBy = 0, nLines = 0, total = null, name = null, dates = [], maxLast = 0;
    const last = (remark) => { // 끝 박스 장수. 모르는 비고가 있으면 실패
      const r = String(remark ?? "").trim();
      if (!r) return 0;
      const m = r.match(/^\(?\s*(?:끝 ?박스\s*(\d+)\s*장|(\d+)\s*pcs in last ctn)\s*\)?$/i);
      if (!m) throw new Error(`모르는 비고: ${r}`);
      return Number(m[1] ?? m[2]);
    };
    const add = (n, remark) => { n = Number(n); const l = last(remark); boxes += n; nLines++; if (l) { shortBy += 1; maxLast = Math.max(maxLast, l); addPart += l; } };
    let addPart = 0;
    for (const l of lines) {
      let m;
      if (/입고 ?예정|들어올 날/.test(l)) { const d = dateIn(l.replace(/^.*?(입고 ?예정일?|들어올 날)/, "")); if (d) dates.push(iso(d)); continue; }
      if ((m = l.match(/^(?:品名|품명(?:\(사진 그대로\))?|Style No\.?|-\s*품명(?:\(사진 그대로\))?)\s*[:：]\s*(.+)$/i))) { name = m[1].trim(); continue; }
      if ((m = l.match(/^(?:TTL CTNS|Total cartons)\s*[:：]\s*(\d+)/i)) || (m = l.match(/합계\s*[:：]?\s*박스\s*(\d+)/)) || (m = l.match(/^합계,+(\d+),?$/))) { total = Number(m[1]); continue; }
      if ((m = l.match(/^-\s*(.+?)\s*—\s*(\d+)\s*박스\s*(\(.*\))?$/))) { add(m[2], m[3]); continue; }
      if ((m = l.match(/^\d+-\d+,[^,]*,[^,]*,(\d+),([^,]*),[\d.]*$/))) { add(m[1], m[2]); continue; }
      if ((m = l.match(/^\d+,([^,]+),[^,]*,[^,]*,(\d+),(.*)$/))) { if (name && norm(name) !== norm(m[1])) throw new Error("품명이 둘"); name = m[1].trim(); add(m[2], m[3]); continue; }
    }
    const uniq = [...new Set(dates)];
    if (!name || !nLines || uniq.length !== 1) throw new Error(`품명·줄·날짜 불확실(${name}, ${nLines}줄, 날짜 ${uniq.length}개)`);
    if (total == null || total !== boxes) throw new Error(`박스 합계 불일치(${total} vs ${boxes})`);
    const sku = skuOfFactoryName(name, factoryOf(doc));
    if (!sku) throw new Error(`품번 모름: ${name}`);
    const c = CARTON(sku);
    if (maxLast > c) throw new Error("끝 박스가 박스당 장수보다 큼");
    const qty = (boxes - shortBy) * c + addPart;
    return [{ doc_id: doc.id, type: "inbound", sku_id: sku.sku_id, qty, date: uniq[0] }];
  };

  const CHANNEL = [["musinsa", /무신사/], ["29cm", /29\s*CM/i], ["wconcept", /W\s*컨셉|더블유\s*컨셉/i], ["kakao", /카카오/], ["smartstore", /스마트스토어|네이버/], ["own", /자사몰|카페24|PG/], ["offline", /매장|카드사|플래그십|직영/]];
  const readSettlement = (doc) => {
    const head = `${doc.from} ${doc.subject}`;
    let ch = CHANNEL.filter(([, re]) => re.test(doc.from));
    if (ch.length !== 1) ch = CHANNEL.filter(([, re]) => re.test(head));
    if (ch.length !== 1) throw new Error("채널 불확실");
    const text = `${doc.body.split(/\r?\n/)[0]} ${doc.subject}`;
    let m = text.match(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*월?/), month;
    if (m) month = `${m[1]}-${String(m[2]).padStart(2, "0")}`;
    else if ((m = text.match(/(\d{1,2})\s*월/))) { const d = fillDate(null, m[1], 1); if (!d) throw new Error("달 불확실"); month = iso(d).slice(0, 7); }
    else throw new Error("달 없음");
    if (!(Number(month.slice(5)) >= 1 && Number(month.slice(5)) <= 12)) throw new Error("달 불확실");
    const amts = [...doc.body.matchAll(/(?:정산|지급)[^:：\n]*(?:금액|액)\s*[:：]\s*([\d,]+)\s*원/g)].map((x) => Number(x[1].replace(/,/g, "")));
    const uniq = [...new Set(amts)];
    if (uniq.length !== 1 || !(uniq[0] > 0)) throw new Error("금액 불확실");
    return [{ doc_id: doc.id, type: "settlement", channel_id: ch[0][0], month, amount: uniq[0] }]; // 서류에 적힌 금액 그대로
  };

  const CODE = [["delivery", /배송/], ["size", /사이즈/], ["defect", /불량/]];
  const MEMO = [["defect", /올 ?풀림|실밥|오염|보풀|단추|찢|구멍|얼룩|지퍼|이염|하자|터짐|불량/], ["size", /기장|실측|치수|사이즈|허리|어깨|너무 큼|큼$|크다|작다|작음|짧|꽉|헐렁/], ["delivery", /언제 와|빨리 받|조회|배송|출고|도착|안 와/]];
  const cls = (table, text) => { const hit = table.filter(([, re]) => re.test(String(text ?? ""))); return hit.length === 1 ? hit[0][0] : hit.length ? "?" : null; };
  const csIssue = (code, memo) => {
    const c = cls(CODE, code), m = cls(MEMO, memo);
    if (c === "?" || m === "?") return null;
    if (c && m && c !== m) return null; // 사유코드와 메모가 어긋나면 비운다
    if (c) return c;
    // 사유코드가 「단순 변심」인데 메모가 불량·사이즈·배송을 말하면 메모대로 넣는다(담당자는 이런 티켓을 비웠다. 검증으로 확인할 것)
    return /단순 ?변심/.test(String(code ?? "")) && CS_MEMO ? m : null;
  };
  const CS_MEMO = true;
  const readTicket = (doc) => {
    const f = (k) => (doc.body.match(new RegExp(`${k}\\s*[:：]\\s*(.*)`)) ?? [])[1]?.trim() ?? "";
    const sku = skuOfPrefix(f("상품"));
    const issue = csIssue(f("사유코드"), f("상담메모"));
    if (!sku || !issue) return [];
    return [{ doc_id: doc.id, type: "cs", sku_id: sku.sku_id, issue }];
  };

  const won = (line) => { // 한 줄에서 금액 하나
    const man = line.match(/(\d+(?:\.\d+)?)\s*만/);
    if (man) return Math.round(Number(man[1]) * 10000);
    const quoted = line.match(/"([\d,]{7,})"/);
    if (quoted) return Number(quoted[1].replace(/,/g, ""));
    const cells = line.split(",").map((c) => c.trim()).filter((c) => /^\d{5,}$/.test(c)).map(Number);
    return cells.length === 1 ? cells[0] : null;
  };
  const readRate = (doc, item, rowRe, perRe) => {
    const vals = [];
    // 메모 줄에 새 단가가 적혀 있으면(예: "1조 일당 5200000원") 그것이 달라진 계약 조건이다
    const memo = doc.body.split(/\r?\n/).filter((l) => /메모/.test(l)).map((l) => (l.match(/(?:일당|1회|회당|비용)\s*([\d,]{6,})\s*원/) ?? [])[1]).filter(Boolean).map((x) => Number(x.replace(/,/g, "")));
    if (memo.length === 1 && memo[0] > 0) return [{ doc_id: doc.id, type: "rate", item, value: memo[0] }];
    if (memo.length > 1) throw new Error("메모 단가가 여럿");
    for (const l of doc.body.split(/\r?\n/)) {
      if (!rowRe.test(l) || /,메모,/.test(l)) continue;
      const amt = won(l); if (!amt) throw new Error("금액 못 읽음");
      const n = Number((l.match(perRe) ?? [])[1] ?? 1);
      const d = (l.match(/20\d{2}-\d{2}-\d{2}/) ?? [""])[0];
      vals.push([d, amt / n]);
    }
    const uniq = [...new Set(vals.map((v) => v[1]))];
    if (uniq.length !== 1 || !Number.isInteger(uniq[0])) throw new Error(`단가가 줄마다 다름: ${uniq.join("/")}`); // 값이 갈리면 비운다
    return [{ doc_id: doc.id, type: "rate", item, value: uniq[0] }];
  };

  // 상품별 색 구성(25FW 패킹리스트에서 모은 것). 상품 이름이 없는 풀필먼트 입고예정 서류의 품번을 맞출 때만 쓴다
  const COLORS = {"에센셜 헤비 티":"멜란지 그레이,블랙,아이보리","집업 코치 재킷":"블랙,카키","로고 인타르시아 니트":"블랙,크림","에센셜 코튼 니트":"네이비,블랙,아이보리,올리브","숏 푸퍼 다운 재킷":"블랙,올리브,크림","노르딕 자카드 니트":"네이비,멜란지 그레이","오버핏 싱글 코트":"브라운,블랙,차콜","로고 스웻셔츠":"네이비,멜란지 그레이,버건디","웰론 숏 패딩":"블랙,아이보리","케이블 니트 베스트":"오트밀,차콜","울 블렌드 비니":"멜란지 그레이,버건디,블랙,오트밀","울 블렌드 블루종":"버건디,블랙,차콜","MA-1 점퍼":"블랙,올리브","플리스 집업 재킷":"네이비,세이지","스웨이드 트러커 재킷":"브라운,블랙","와이드 치노 팬츠":"블랙,올리브,카키","숄칼라 니트 풀오버":"브라운,차콜","에센셜 스웻셔츠":"멜란지 그레이,블랙,아이보리","구스 롱 다운":"블랙,차콜","와이드 카고 팬츠":"블랙,차콜,카키","발마칸 코트":"블랙,차콜","데님 트러커 재킷":"블랙,스카이블루","니트 폴로":"네이비,브라운","니트 후드 집업":"멜란지 그레이,차콜","하프집업 니트":"멜란지 그레이,브라운,크림","나일론 투턱 카고 팬츠":"블랙,올리브","카펜터 데님 팬츠":"블랙,스카이블루","램스울 크루넥 니트":"네이비,블랙,오트밀","후드 다운 파카":"블랙,차콜,카키","피그먼트 후드 집업":"브라운,차콜","풀집업 니트 카디건":"블랙,차콜","울 바시티 재킷":"네이비,블랙","오버핏 케이블 니트":"멜란지 그레이,버건디,아이보리,차콜","헤비웨이트 후디":"네이비,멜란지 그레이,블랙,오트밀","울 블렌드 슬랙스":"블랙,차콜","그래픽 롱슬리브 티":"블랙,아이보리","하이넥 보아 플리스":"브라운,블랙,크림","경량 다운 베스트":"네이비,블랙,차콜","케이블 머플러":"멜란지 그레이,버건디,오트밀","와이드 스웻 팬츠":"멜란지 그레이,블랙,오트밀","와플 니트 롱슬리브":"멜란지 그레이,블랙,아이보리","모헤어 터치 니트":"멜란지 그레이,블랙,크림","코듀로이 와이드 팬츠":"브라운,차콜"};
  // 풀필먼트(핏풀) 입고예정 확정: 수량은 줄의 합, 날짜는 입고예정일. 상품 이름이 없으면 색 구성과 들어올 발주 수량이 함께 맞는 상품이 하나일 때만 넣는다
  const ITEM = {"3115965":"숄칼라 니트 풀오버","3118928":"하이넥 보아 플리스","3128915":"집업 코치 재킷","3135932":"스웨이드 트러커 재킷","3156873":"플리스 집업 재킷","3165895":"MA-1 점퍼","3169609":"에센셜 코튼 니트","3180646":"에센셜 코튼 니트","3184837":"나일론 투턱 카고 팬츠","3187152":"MA-1 점퍼","3211774":"집업 코치 재킷","3216554":"모헤어 터치 니트","3233910":"로고 스웻셔츠","3234335":"스웨이드 트러커 재킷","3243381":"노르딕 자카드 니트","3248870":"하이넥 보아 플리스","3254652":"로고 스웻셔츠","3259990":"경량 다운 베스트","3275361":"로고 스웻셔츠","3296164":"로고 볼캡","3308289":"헤비 롱슬리브 티","3327893":"옥스퍼드 오버셔츠","3329175":"울 블렌드 슬랙스","3379644":"케이블 머플러","3398537":"모헤어 터치 니트","3419187":"오버핏 케이블 니트","3429649":"하이넥 보아 플리스","3481801":"플리스 집업 재킷","3505363":"에센셜 코튼 니트","3508295":"울 블렌드 슬랙스","3522747":"모헤어 터치 니트","3527433":"로고 볼캡","3540397":"하프집업 니트","3553956":"오버핏 싱글 코트","3560700":"숄칼라 니트 풀오버","3596193":"오버핏 케이블 니트","3599644":"경량 다운 베스트","3610761":"노르딕 자카드 니트","3627077":"로고 볼캡","3675294":"경량 다운 베스트","3679542":"케이블 니트 베스트","3691439":"헤비 롱슬리브 티","3692995":"오버핏 케이블 니트","3725532":"나일론 투턱 카고 팬츠","3780187":"오버핏 싱글 코트","3787136":"오버핏 케이블 니트","3821316":"케이블 머플러","3834115":"울 바시티 재킷","3839438":"오버핏 싱글 코트","3866567":"하프집업 니트","3895563":"케이블 머플러","3896141":"옥스퍼드 오버셔츠","3898209":"울 바시티 재킷","3921499":"케이블 니트 베스트","3926728":"헤비 롱슬리브 티","3980249":"하프집업 니트","3991417":"에센셜 코튼 니트"};
  const readFulfil = (doc) => {
    const lines = doc.body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let qty = 0, n = 0; const dates = new Set(), nameSet = new Set(), colors = new Set(), codes = new Set();
    for (const l of lines) {
      let m;
      if ((m = l.match(/^입고예정일\s*[:：]\s*(.+)$/))) { const d = dateIn(m[1]); if (d) dates.add(iso(d)); continue; }
      if ((m = l.match(/^\d+,\[STRATA\]\s*([^,]+),([^,/]+)\/[^,]*,(\d+)$/))) { nameSet.add(m[1].trim()); colors.add(m[2].trim()); qty += Number(m[3]); n++; continue; }
      if ((m = l.match(/^(20\d{2}[/.\-]\d{1,2}[/.\-]\d{1,2}),[^,]*,\d+,([^,/]+)\/[^,]*,(\d+)$/))) { const d = dateIn(m[1]); if (d) dates.add(iso(d)); colors.add(m[2].trim()); qty += Number(m[3]); n++; codes.add((l.split(",")[2] ?? "").trim()); continue; }
    }
    if (!n || dates.size !== 1 || nameSet.size > 1) throw new Error("입고예정 서류의 줄·날짜·상품 불확실");
    let sku = null;
    if (nameSet.size === 1) sku = byName.get(norm([...nameSet][0])) ?? null;
    else if (codes.size && [...codes].every((c) => ITEM[c]) && new Set([...codes].map((c) => ITEM[c])).size === 1) sku = byName.get(norm(ITEM[[...codes][0]])) ?? null; // 풀필먼트 상품번호(21FW~25FW 서류에서 모은 것)
    else {
      const key = [...colors].sort().join(",");
      const cand = skus.filter((s) => (COLORS[s.name] ?? key) === key && (s.on_order ?? []).some((o) => Math.abs(o.qty - qty) <= o.qty * 0.2));
      if (cand.length === 1) sku = cand[0];
    }
    if (!sku) throw new Error("입고예정 서류의 품번 모름");
    return [{ doc_id: doc.id, type: "inbound", sku_id: sku.sku_id, qty, date: [...dates][0] }];
  };

  const KIND = [["airport", /공항/], ["stage", /무대|공연|콘서트/], ["broadcast", /방송|예능/], ["pictorial", /화보/], ["drama", /드라마/]];
  // 협찬 일정 공유(마케팅·PR): 협찬 상품, 노출일, 노출처 / 판매 급증 알림(온라인 운영): 상품, 급증 시작일, 유입 검색어
  const readExposure = (doc) => {
    const f = (k) => (doc.body.match(new RegExp(`${k}\\s*[:：]\\s*(.*)`)) ?? [])[1]?.trim() ?? "";
    const plan = /협찬/.test(doc.subject);
    const sku = plan ? skuOfPrefix(f("협찬 상품")) : (() => { const hit = skusInText(doc.body.split(/\r?\n/)[0]); return hit.length === 1 ? hit[0] : null; })();
    const date = plan ? dateIn(f("노출일")) : dateIn((doc.body.match(/((?:20\d{2}\s*[.\-/년]\s*)?\d{1,2}\s*(?:[.\-/]|월\s*)\s*\d{1,2}\s*일?)\s*부터/) ?? [])[1] ?? "");
    const kind = cls(KIND, plan ? f("노출처") : f("유입 검색어") || doc.body);
    if (!sku || !date) throw new Error("협찬·급증 서류의 상품·날짜 불확실");
    expo.push({ sku_id: sku.sku_id, date: iso(date), kind: kind && kind !== "?" ? kind : null, doc: doc.id, plan, grade: f("등급"), note: (plan ? f("비고") : f("유입 검색어")).slice(0, 60) });
    return kind && kind !== "?" ? [{ doc_id: doc.id, type: "exposure", sku_id: sku.sku_id, date: iso(date), kind }] : [];
  };
  const expo = []; // 이 턴에 새로 읽은 셀럽 착용

  // 공장 메신저 캡처의 납기: 「평소보다 N일 더」는 ERP 공장 납기 + N, 「출고까지 N일」은 N 그대로(22FW·24FW 담당자 기록과 맞춰 확인)
  const readChat = (doc) => {
    const factory = factoryOf(doc), out = new Map(), bad = new Set();
    for (const raw of doc.body.split(/\r?\n/)) {
      const l = raw.replace(/^.*?\(\d{1,2}:\d{2}\):\s*/, "").trim();
      let m, days = null, name = null;
      if ((m = l.match(/^(.+?)\s*(?:평소보다\s*(\d+)\s*일 더|交期比平时多\s*(\d+)\s*天|needs (\d+) more days)/))) { name = m[1]; days = "+" + (m[2] ?? m[3] ?? m[4]); }
      else if ((m = l.match(/^(.+?)\s*(?:오더 주시면 출고까지\s*(\d+)\s*일|下单到出货要\s*(\d+)\s*天|lead time (\d+) days)/))) { name = m[1]; days = m[2] ?? m[3] ?? m[4]; }
      if (!name) continue;
      const sku = skuOfFactoryName(name.trim(), factory);
      if (!sku) continue;
      const v = String(days).startsWith("+") ? (sku.factory_leadtime_days ?? NaN) + Number(days.slice(1)) : Number(days);
      if (!Number.isInteger(v) || v <= 0 || v > 300) continue;
      if (out.has(sku.sku_id) && out.get(sku.sku_id) !== v) bad.add(sku.sku_id);
      out.set(sku.sku_id, v);
    }
    return [...out].filter(([id]) => !bad.has(id)).map(([sku_id, leadtime_days]) => ({ doc_id: doc.id, type: "leadtime", sku_id, leadtime_days }));
  };
  const readDoc = (doc) => {
    const subj = doc.subject ?? "";
    if (/PACKING|패킹/i.test(subj)) return readPacking(doc);
    if (/정산 ?내역/.test(subj)) return readSettlement(doc);
    if (/상담 ?티켓/.test(subj)) return readTicket(doc);
    if (/자금일보/.test(subj)) return readRate(doc, "inspection_crew_day", /검품.*일당|일당.*검품/, /(\d+)\s*조분/);
    if (/입고예정/.test(subj)) return readFulfil(doc);
    if (/캡처/.test(subj)) return readChat(doc);
    if (/협찬 ?일정|판매 ?급증/.test(subj)) return readExposure(doc);
    if (/지출품의/.test(subj)) return readRate(doc, "reorder_meeting", /리오더 ?회의/, /(\d+)\s*회분/);
    return []; // 카톡·위챗 캡처, 화이트보드, 단순 변심 내역: 넣을 칸이 확실하지 않아 비운다
  };
  const forms = new Map((inbox.forms ?? []).map((f) => [f.type, f]));
  for (const doc of fresh) {
    try {
      for (const r of readDoc(doc)) if (forms.has(r.type) && bySku.has(r.sku_id ?? skus[0]?.sku_id)) records.push(r);
    } catch (e) { mem.skipped.push(`${doc.id}: ${e.message}`.slice(0, 120)); }
  }

  // ── 조치 ──
  try {
    const OK = ["reorder_now", "inspect_first", "reorder_scale", "ad_budget"]; // 승인받은 것만. 예약 배송은 취소 비용(21일 안에 미입고 시 장당 2만 원) 때문에 걸지 않는다
    const can = (t) => (state.actions ?? []).includes(t) && OK.includes(t);
    const act = (type, sku_id, value, reason) => { if (can(type)) actions.push({ type, sku_id, value, reason: reason.slice(0, 300) }); };
    const day = round.day ?? 0;
    const n0 = (x) => Math.round(x).toLocaleString("ko-KR");
    const eok = (x) => `${(x / 1e8).toFixed(1)}억`;
    const md = (isoDate) => `${Number(isoDate.slice(5, 7))}/${Number(isoDate.slice(8, 10))}`;

    // 1) 검품 조(이도겸 파트장과 약속): 전날 검품 대기가 12,000장을 넘을 때만 2조. 아니면 우리가 올린 값을 놓아 1조로 돌린다
    const stuck = skus.reduce((a, s) => a + (s.in_inspection ?? 0), 0);
    if (state.levers && "inspectors" in state.levers) {
      if (stuck > 12000) levers.inspectors = 2; // 25FW 검증: 2조 +4.21억, 3조 +3.98억이라 2조까지만
      else if (state.lever_from?.inspectors === "tool") levers.inspectors = null;
    }

    // 검품 순서(이도겸 파트장과 약속: 광고 중인 상품 먼저). 비용 없음
    if (state.levers && "inspection_priority" in state.levers && state.levers.inspection_priority !== "ad_top") levers.inspection_priority = "ad_top";

    // 2) 리오더 전에 통장 잔고부터 본다(석영모 팀장과 약속). 한 턴의 지금 리오더 발주액은 잔고의 15%까지
    const cashRows = tables?.cash_daily ?? [];
    const balance = Number(cashRows.length ? cashRows[cashRows.length - 1].balance : NaN);
    let budget = Number.isFinite(balance) ? Math.max(0, balance) * 0.15 : 0; // 잔고를 못 읽으면 리오더를 걸지 않는다
    const cashNote = (cost) => (Number.isFinite(balance) ? `전날 잔고 ${eok(balance)} 확인, 발주액 ${eok(cost)}.` : "");

    const daily = (s) => { const d = 7 - (s.stockout_days_7d ?? 0); return d > 0 ? (s.sold_7d ?? 0) / d : 0; };
    const avail = (s, untilIso) => (s.on_hand ?? 0) + (s.in_inspection ?? 0) + (s.on_order ?? []).filter((o) => !untilIso || o.ship_date <= untilIso).reduce((a, o) => a + o.qty, 0);
    const IN_DAYS = 7; // 공장 출고 뒤 운송·검품에 드는 날(어림)
    // 납기 지연: 해외 공장(공장 50일 이상)이 메신저로 알린 춘절 휴무. 생산 기간이 휴무에 걸리면 25FW 실적대로 36일 늦는다
    //   (25FW: 칭다오 65일 상품을 27일째에 지금 리오더 → 128일째 입고 = 65+36일. 정기 리오더 800장·1,500장도 같은 식으로 시즌 뒤에 들어왔다)
    let hol = null;
    for (const doc of inbox.docs) {
      const m = doc.body.match(/放假[^：:\n]*[：:]\s*(\d{1,2})月(\d{1,2})日\s*至\s*(\d{1,2})月(\d{1,2})日/) ?? doc.body.match(/(?:춘절|설|연휴|휴무)[^\n]*?(\d{1,2})[/.월]\s*(\d{1,2})일?\s*[~\-–]\s*(\d{1,2})[/.월]\s*(\d{1,2})/);
      if (!m) continue;
      const a = fillDate(null, m[1], m[2]), b = fillDate(null, m[3], m[4]);
      if (a && b && b > a) { hol = { from: Math.round((a - startDate) / DAY), to: Math.round((b - startDate) / DAY), text: `${m[1]}/${m[2]}~${m[3]}/${m[4]}`, doc: doc.id }; break; }
    }
    const HOL_LATE = 36;
    const late = (s, orderDay) => (hol && (s.factory_leadtime_days ?? 0) >= 50 && orderDay <= hol.to && orderDay + (s.factory_leadtime_days ?? 0) >= hol.from ? HOL_LATE : 0);
    const holNote = (s, orderDay) => (late(s, orderDay) ? ` 춘절 휴무(${hol.text}, ${hol.doc})에 걸려 ${HOL_LATE}일 더 늦는다.` : "");
    const done = new Set();
    const reorder = (s, qty, why) => {
      if (!can("reorder_now") || !s.scheduled || s.recalled || done.has(s.sku_id)) return false;
      // 상한: 이번 시즌 첫날 기준 평소 하루 판매의 60일치(급증 배수를 그대로 믿지 않는다. 셀럽 대응 잔여는 평가손 40%. 26FW 비니는 사흘째 정상으로 돌아왔다)
      const b = (base ?? []).find((x) => x.sku_id === s.sku_id);
      const cap = b && b.sold_7d > 0 ? Math.max(s.moq ?? 1, Math.round((b.sold_7d / 7) * 60)) : 30000;
      if (qty > cap) { why += ` 상한(평소 하루 ${n0(b.sold_7d / 7)}장×60일=${n0(cap)}장)으로 줄인다.`; qty = cap; }
      qty = Math.min(30000, Math.max(Math.round(qty), s.moq ?? 1));
      const cost = qty * (s.unit_cost ?? 0);
      if (cost > budget) return false; // 잔고 한도를 넘으면 걸지 않는다
      budget -= cost; done.add(s.sku_id); mem.reordered[s.sku_id] = day;
      act("reorder_now", s.sku_id, qty, `${why} ${cashNote(cost)}`);
      return true;
    };

    // 3) 셀럽 착용(협찬 공문·판매 급증 알림): 노출 전에 들어올 수 있으면 지금 리오더, 그 상품은 검품 우선
    const SPARE_BASE = 21, SPARE_S = 45; // 여유 날(S급이고 잘 보이는 노출은 45일치. 25FW 숏 다운 무대 착용은 평소 7장 → 105장, 미충족 880장)
    // 여유 날: 노출 뒤 더 팔릴 양을 평소 3주치로 본다(25FW 로고 스웻셔츠는 무대 착용 뒤 품절됐고 13일 뒤에야 리오더했다)
    for (const e of expo) {
      const s = bySku.get(e.sku_id); if (!s) continue;
      const d = daily(s), lead = s.factory_leadtime_days ?? 0;
      const toExpo = Math.round((new Date(`${e.date}T00:00:00Z`) - today) / DAY);
      const arrive = day + lead + late(s, day) + IN_DAYS;
      const label = e.plan ? `협찬 공문 ${e.doc}: ${md(e.date)} ${e.kind ?? "노출"}` : `판매 급증 알림 ${e.doc}: ${md(e.date)}부터 유입 급증`; // 협찬 상대 이름은 적지 않는다(본부장 조건)
      if ((s.in_inspection ?? 0) > 0) act("inspect_first", s.sku_id, true, `${label}. 이 상품 물량을 검품 줄 맨 앞으로 보내 노출 수요에 맞춘다(검품 대기 ${n0(s.in_inspection ?? 0)}장, 들어올 발주 ${n0(avail(s) - (s.on_hand ?? 0) - (s.in_inspection ?? 0))}장).`);
      if (arrive > SEASON_DAYS - 14) continue; // 시즌 끝 2주 전까지 못 들어오면 걸지 않는다(춘절에 걸리는 해외 공장 포함)
      // 공문의 비고(상품이 어떻게 보이는지)를 읽는다. 24FW 로고 자카드 니트는 미리 2,600장 깔았다가 "무대 조명에 로고 안 보임"으로 964장 남았다(MD 판매 회고)
      const hidden = /안 ?보|가려|가림|잠깐|일부만|미정|불확실|안쪽|이너로/.test(e.note ?? "");
      const shown = /내내|보이는|전면|단독|클로즈업|메인/.test(e.note ?? "");
      if (e.plan && hidden) continue; // 안 보이면 안 팔린다: 미리 걸지 않고 판매 급증 알림이 오면 그때 본다
      const SPARE = e.plan && shown && /S/i.test(e.grade ?? "") ? SPARE_S : SPARE_BASE;
      if (e.plan && toExpo > 0) {
        const left = avail(s, e.date) - d * toExpo;
        const size = d * (lead + SPARE) - left;
        const reach = lead + late(s, day) + IN_DAYS <= toExpo ? "노출 전에 들어온다" : `노출 ${lead + IN_DAYS - toExpo}일 뒤에 들어온다`;
        if (size > 0) reorder(s, size, `${label}까지 ${toExpo}일. 공장 ${lead}일+입고·검품 ${IN_DAYS}일이라 ${reach}. 하루 ${n0(d)}장×(공장 ${lead}+여유 ${SPARE}일) − 노출일 예상 재고 ${n0(left)}장 = ${n0(size)}장.`);
      } else {
        const size = d * (lead + IN_DAYS) - avail(s); // 이미 오른 판매 속도가 입고 때까지 이어진다고 본다
        if (size > 0 && lead < 50) reorder(s, size, `${label}. 최근 7일 하루 ${n0(d)}장×(공장 ${lead}+입고·검품 ${IN_DAYS}일) − 재고·발주 ${n0(avail(s))}장 = ${n0(size)}장.`);
      }
    }
    // 품절 위험만 보고 거는 지금 리오더는 넣지 않는다: 25FW 검증에서 작은 지금 리오더가 더 큰 정기 리오더를 밀어내 −0.94억이었다
    mem.exposures.push(...expo);
    const expoSkus = new Set(mem.exposures.map((e) => e.sku_id));

    // 4) 상품마다: 정기 리오더가 시즌 안에 못 들어오면 멈추고, 재고가 0인데 물량이 대기 중이면 검품 우선
    // 5) 품절 상품 광고(윤서진·석영모와 약속 ⑥): 팔 물건이 없고 다음 턴 전에 들어올 것도 없는 상품만 상품 일 광고비를 0으로. 재고가 돌아오면 회사 정책대로 되돌린다
    const nextIso = iso(new Date(startDate.getTime() + (round.next_day ?? SEASON_DAYS) * DAY));
    for (const s of skus) {
      if (!s.launched) continue;
      const empty = (s.on_hand ?? 0) === 0 && (s.in_inspection ?? 0) === 0;
      const coming = (s.on_order ?? []).some((o) => o.ship_date <= nextIso);
      if (empty && !coming && (s.ad_daily ?? 0) > 0 && s.overrides?.ad_budget !== 0) act("ad_budget", s.sku_id, 0, `창고 재고 0장·검품 대기 0장이고 다음 턴(${md(nextIso)}) 전에 들어올 발주도 없다. 팔 수 없는 날의 광고비 하루 ${n0(s.ad_daily)}원을 멈춘다(26FW 1턴 품절일 광고비 2,290만 원). 재고가 들어오면 되돌린다.`);
      else if (s.overrides?.ad_budget === 0 && (!empty || coming)) act("ad_budget", s.sku_id, null, `재고가 돌아와(창고 ${n0(s.on_hand ?? 0)}장, 검품 대기 ${n0(s.in_inspection ?? 0)}장) 광고비를 회사 정책대로 되돌린다.`);
    }
    // 정기 회의는 4주마다(25FW 리오더 입고일로 거꾸로 세면 12·40·68·96일째). 이 턴 뒤 첫 회의에 걸었을 때 들어오는 날을 본다
    const meet = [12, 40, 68, 96].find((m) => m >= day);
    for (const s of skus) {
      if (!s.launched && !s.scheduled) continue;
      const lead = s.factory_leadtime_days ?? 0;
      const arrive = meet == null ? SEASON_DAYS : meet + lead + late(s, meet) + 1;
      if (arrive >= SEASON_DAYS - 21 && !expoSkus.has(s.sku_id) && s.overrides?.reorder_scale !== 0) {
        act("reorder_scale", s.sku_id, 0, meet == null ? `남은 정기 회의가 없다(${day}일째). 이 상품만 정기 리오더를 멈춘다.` : `공장 ${lead}일: 다음 정기 회의(${meet}일째)에 걸면 ${arrive}일째에 들어와 시즌 ${SEASON_DAYS}일 안에 팔 날이 3주도 안 된다.${holNote(s, meet)} 25FW에도 해외 공장 정기 리오더 2,300장이 시즌 뒤에 들어왔다. 이 상품만 정기 리오더를 멈춘다.`);
      }
      if ((s.on_hand ?? 0) === 0 && ((s.in_inspection ?? 0) > 0) && !expoSkus.has(s.sku_id) && !s.overrides?.inspect_first) {
        act("inspect_first", s.sku_id, true, `창고 재고 0장인데 검품 대기 ${n0(s.in_inspection)}장: 팔 물건이 검품 줄에 묶여 있어 맨 앞으로 보낸다(전체 검품 대기 ${n0(stuck)}장).`);
      }
    }
  } catch (e) { mem.skipped.push(`조치: ${e.message}`.slice(0, 120)); }

  mem.skipped = mem.skipped.slice(0, 60);
  return { records, levers, actions, memory: mem };
}

async function readTable(client, id, table) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_ROWS) {
    const page = (await client.yearData(id, table, { limit: PAGE_ROWS, offset })).rows ?? [];
    rows.push(...page);
    if (page.length < PAGE_ROWS) return rows;
  }
}

const skuList = (body) => {
  const skus = Array.isArray(body) ? body : body?.skus;
  if (!Array.isArray(skus)) throw new Error("skus 응답이 목록이 아닙니다");
  return skus;
};

// 턴 하나를 읽는다. 지금 턴은 서버가 정한다(state.round). 끝난 시즌과 닫힌 시즌은 상태만 읽고 돌아온다
async function readRound(client, id, tableNames, base) {
  const state = await client.yearState(id);
  const round = state?.round;
  if (!round || !Number.isInteger(round.index)) throw new Error("state 응답에 턴(round)이 없습니다");
  if (round.done || state.open === false) return { round, state };
  // 턴이 정해진 뒤의 읽기 셋(상품·표·서류)은 서로 기다릴 까닭이 없어 함께 보낸다(11-29 리허설: 한 턴의 왕복이 차례로 쌓여 지난 시즌 한 바퀴가 길었다)
  const [skuBody, tableRows, inbox] = await Promise.all([
    client.yearSkus(id),
    Promise.all(tableNames.map(async (name) => [name, await readTable(client, id, name)])),
    client.yearInbox(id),
  ]);
  const skus = skuList(skuBody);
  const tables = Object.fromEntries(tableRows);
  if (!Array.isArray(inbox?.docs)) throw new Error("inbox 응답에 서류(docs)가 없습니다");
  return { round, state, skus, base, tables, inbox, fresh: inbox.docs.filter((doc) => doc.round === round.index) };
}

// 호출 하나가 실패해도 멈추지 않는다. 적어 두고 다음으로 간다
async function attempt(log, label, call) {
  try {
    return { ok: true, value: await call() };
  } catch (e) {
    log(`  ${label} 실패: ${e.message}${e.code === "LEVER_LOCKED" ? " → 승인을 받지 않은 정책입니다" : ""}`);
    return { ok: false, error: e };
  }
}

// 서버가 답하지 않은 실패: 응답이 오지 않았거나(시간 초과, 끊김) 읽지 못했거나, 서버가 몰렸다(429, 5xx). 쓰기면 서버가 받았는지 알 수 없다.
// 형식이 틀리거나 승인이 없어 서버가 받지 않은 것(그 밖의 4xx)은 다시 보내도 같으므로 여기에 들지 않는다
// 429 가운데 다시 보내도 바뀌지 않는 것(검증 횟수를 다 씀 NO_RUNS_LEFT, 질문 한도 CHAT_LIMIT)은 답한 실패로 본다(명세의 오류 표: 멈추기)
const FINAL_429 = new Set(["NO_RUNS_LEFT", "CHAT_LIMIT"]);
// 409 CONFLICT(다른 요청과 겹쳤다)는 명세의 오류 표가 「다시 보낸다」로 적은 것이라 같이 다시 한다(턴이 달라진 409는 MOVED로 따로 본다)
// VERIFY_QUEUED: 같은 시즌의 앞 검증을 기다리다 한 번의 몫을 넘겼다(거절이 아니다, 같은 요청 id로 다시 부르면 차례를 잇는다)
export const unsure = (e) => !e?.status || e.status === 408 || (e.status === 429 && !FINAL_429.has(e.code)) || e.status >= 500 || e.code === "CONFLICT" || e.code === "INVALID_RESPONSE" || e.code === "VERIFY_QUEUED";

// 호출 하나를 서버가 답할 때까지 한다. 서버가 답하지 않으면(unsure) until()까지 다시 한다. 읽기와 쓰기가 같은 법을 쓴다.
// 쓰기는 같은 요청 id로 다시 보낸다(서버는 같은 요청 id를 한 번만 처리한다). 끝내 답이 없으면 { ok: false, unsure: true }를 돌려준다. 쓰기면 그 턴을 닫지 않는다
async function sure(log, label, call, until) {
  const end = until();
  let requestId;
  for (let n = 1; ; n++) {
    const r = await attempt(log, label, () => call(requestId));
    if (r.ok || !unsure(r.error)) return r;
    requestId = r.error?.requestId ?? requestId;
    const pause = Math.min(RESEND_WAIT_MS, 1000 * n);
    if (Date.now() + pause >= end) return { ...r, unsure: true };
    log(`  ${label}: 서버 응답이 없어 ${pause / 1000}초 후 다시 시도합니다${requestId ? " · 같은 요청 id" : ""}`);
    await new Promise((ok) => setTimeout(ok, pause));
  }
}
// 다시 보낼 때만 요청 id를 싣는다
const withId = (opt, requestId) => (requestId ? { ...opt, requestId } : opt);

// handle이 돌려준 것의 형식. 틀리면 그 턴에는 아무것도 넣지 않는다
const PLAN_KEYS = new Set(["records", "levers", "actions", "handoffs", "memory"]);
const jsonOk = (v) => {
  try {
    return JSON.stringify(v) !== undefined;
  } catch {
    return false;
  }
};
export function planProblem(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return `객체 { records, levers, actions, memory }가 아니라 ${v === null ? "null" : Array.isArray(v) ? "배열" : typeof v}입니다`;
  const extra = Object.keys(v).filter((k) => !PLAN_KEYS.has(k));
  if (extra.length) return `알 수 없는 칸이 있습니다: ${extra.join(", ")}. records, levers, actions, handoffs, memory만 받습니다`;
  // 셋을 다 적어야 한다: 빠뜨린 칸을 「넣을 것이 없다」로 읽지 않는다
  const missing = ["records", "levers", "actions"].filter((k) => v[k] === undefined);
  if (missing.length) return `${missing.join(", ")}이(가) 없습니다. 넣을 내용이 없으면 빈 값 [] 또는 {}을 넣어 주세요`;
  if (!Array.isArray(v.records)) return "records가 배열이 아닙니다";
  if (!Array.isArray(v.actions)) return "actions가 배열이 아닙니다";
  if (!v.levers || typeof v.levers !== "object" || Array.isArray(v.levers)) return "levers가 { 정책 key: 값 } 객체가 아닙니다";
  const bad = v.records.findIndex((r) => !r || typeof r !== "object" || typeof r.doc_id !== "string" || typeof r.type !== "string");
  if (bad >= 0) return `records ${bad + 1}번째에 doc_id·type이 없습니다`;
  const badA = v.actions.findIndex((a) => !a || typeof a !== "object" || typeof a.type !== "string" || typeof a.sku_id !== "string");
  if (badA >= 0) return `actions ${badA + 1}번째에 type·sku_id가 없습니다`;
  if (v.handoffs !== undefined) {
    if (!Array.isArray(v.handoffs)) return "handoffs가 배열이 아닙니다";
    const badH = v.handoffs.findIndex((h) => !h || typeof h !== "object" || typeof h.doc_id !== "string" || !(typeof h.owner === "string" || h.owner === null) || (h.records !== undefined && !Array.isArray(h.records)));
    if (badH >= 0) return `handoffs ${badH + 1}번째에 doc_id·owner가 없거나 records가 배열이 아닙니다`;
  }
  if (v.memory !== undefined && !jsonOk(v.memory)) return "memory를 JSON으로 적을 수 없습니다";
  return null;
}

// 칸 하나가 양식의 형식(kind)에 맞는지. 값이 맞는지는 보지 않는다
const FIELD_OK = {
  int: (x) => Number.isInteger(x) && x >= 0,
  date: (x) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x),
  month: (x) => typeof x === "string" && /^\d{4}-\d{2}$/.test(x),
};
const SCALAR = (x) => x === null || ["number", "string", "boolean"].includes(typeof x);
function fieldProblem(fd, x, skuIds) {
  if (x === undefined || x === null || x === "") return `${fd.key} 칸이 비어 있습니다`;
  if (FIELD_OK[fd.kind]) return FIELD_OK[fd.kind](x) ? null : `${fd.key}가 ${fd.kind} 형식이 아닙니다`;
  if (fd.kind === "enum" || (fd.kind === "channel" && fd.options)) return fd.options?.includes(x) ? null : `${fd.key}는 ${(fd.options ?? []).join(", ")} 가운데 하나여야 합니다`;
  if (fd.kind === "sku" && !skuIds.has(x)) return `${fd.key}: 그 시즌 상품 표에 없는 품번입니다(${x})`;
  return typeof x === "string" ? null : `${fd.key}는 문자열이어야 합니다`;
}
function actionProblem(def, a, skuIds, unscheduled = new Set()) {
  if (!def) return `없는 상품별 조치입니다: ${a.type}. 이름은 GET /api/definitions에서 확인할 수 있습니다`;
  if (!skuIds.has(a.sku_id)) return `그 시즌 상품 표에 없는 품번입니다(${a.sku_id})`;
  // 서버와 같은 양식: 값 없이(null) 보내도 되는 조치는 nullable인 것뿐이다. 판매 시작일이 없는 상품(scheduled false)에는 지금 리오더를 받지 않는다(409 NOT_SCHEDULED).
  // 서버는 받을 수 없는 줄만 rejected로 빼고 나머지를 넣는다. 이 스타터는 그 전에 여기서 걸러 그 턴을 판단 실패로 둔다
  if ((a.value === null || a.value === undefined) && def.kind !== "none" && !def.nullable) return `${a.type}에는 값이 필요합니다. null로 보낼 수 없습니다`;
  if (a.type === "reorder_now" && unscheduled.has(a.sku_id)) return `판매 시작일이 없는 상품입니다: ${a.sku_id}. skus의 scheduled가 true가 된 뒤 보내 주세요`;
  if (def.kind === "number" && a.value !== null && !(Number.isFinite(a.value) && (def.min ?? -Infinity) <= a.value && a.value <= (def.max ?? Infinity)))
    return `${a.type}의 value는 ${def.min ?? ""}~${def.max ?? ""} 사이의 숫자여야 합니다`;
  if (def.kind === "number" && def.step && a.value !== null && Math.abs((a.value - (def.min ?? 0)) / def.step - Math.round((a.value - (def.min ?? 0)) / def.step)) > 1e-6)
    return `${a.type}의 value는 ${def.step} 단위여야 합니다`;
  if (def.kind === "bool" && a.value !== null && typeof a.value !== "boolean") return `${a.type}의 value는 true 또는 false여야 합니다`;
  if (a.reason !== undefined && a.reason !== null && (typeof a.reason !== "string" || a.reason.trim().length > REASON_MAX)) return `변경 사유 reason은 ${REASON_MAX}자 이하의 문자열이어야 합니다`;
  return null;
}
function leverProblem(def, key, value) {
  if (!def) return `없는 정책입니다: ${key}. 이름은 GET /api/definitions의 levers에서 확인할 수 있습니다`;
  if (value === null) return null;
  if (Array.isArray(def.options) && def.options.length) return def.options.some((o) => o.value === value) ? null : `${def.options.map((o) => o.value).join(", ")} 가운데 하나여야 합니다`;
  if (def.kind === "number") {
    if (!Number.isFinite(value)) return "숫자여야 합니다";
    if ((def.min ?? -Infinity) > value || value > (def.max ?? Infinity)) return `${def.min ?? ""}~${def.max ?? ""} 사이여야 합니다`;
    if (def.step && Math.abs((value - (def.min ?? 0)) / def.step - Math.round((value - (def.min ?? 0)) / def.step)) > 1e-6) return `${def.step} 단위여야 합니다`;
  }
  if (def.kind === "bool" && typeof value !== "boolean") return "true 또는 false여야 합니다";
  return null;
}
// 넘기기 한 건의 형식(서버와 같은 기준): 서류 번호, owner(글자, null이면 거두기), 메모는 10개까지 · 메모마다 아는 칸 하나 이상 · 칸은 그 양식의 칸이고 기록과 같은 형식, note는 300자까지
const MEMO_MAX = 10;
const NOTE_MAX = 300;
function handoffProblem(h, docIds, forms, skuIds) {
  if (!docIds.has(h.doc_id)) return `그 시즌 서류함에 없는 서류 번호입니다(${h.doc_id})`;
  if (h.note !== undefined && h.note !== null && (typeof h.note !== "string" || h.note.trim().length > NOTE_MAX)) return `note는 ${NOTE_MAX}자 이하의 문자열이어야 합니다`;
  const memos = h.records ?? [];
  if (memos.length > MEMO_MAX) return `메모는 서류마다 최대 ${MEMO_MAX}개까지 넣을 수 있습니다`;
  for (const [j, m] of memos.entries()) {
    const form = m && typeof m === "object" ? forms.get(m.type) : undefined;
    if (!form) return `메모 ${j + 1}번째: 없는 기록 종류입니다(종류는 inbox.forms)`;
    const keys = Object.keys(m).filter((k) => k !== "type");
    if (!keys.length) return `메모 ${j + 1}번째: 확인한 칸을 하나 이상 넣어 주세요`;
    const extra = keys.filter((k) => !form.fields.some((fd) => fd.key === k));
    if (extra.length) return `메모 ${j + 1}번째: 양식에 없는 칸입니다(${extra.join(", ")})`;
    const bad = form.fields.filter((fd) => fd.key in m).map((fd) => fieldProblem(fd, m[fd.key], skuIds)).find(Boolean);
    if (bad) return `메모 ${j + 1}번째: ${bad}`;
  }
  return null;
}
/**
 * 돌려준 것이 공개된 양식에 맞는지: 기록은 그 시즌 서류함의 forms(종류마다 칸과 형식)와 서류 번호, 상품별 조치는 GET /api/definitions의 이름·형식·범위, 품번은 그 시즌 상품 표.
 * 맞지 않으면 넣기 전에 멈춘다. 기록·조치가 맞는 값인지는 보지 않는다
 */
/** 기록 하나의 형식 문제(없으면 null). 틀린 칸을 모두 알린다(한 칸씩 고치고 다시 돌리지 않게. 11-24 운영 독립 플레이) */
function recordProblem(r, forms, docIds, skuIds) {
  const form = forms.get(r?.type);
  return !form ? `없는 기록 종류입니다(${r?.type}). 종류는 inbox.forms`
    : !docIds.has(r.doc_id) ? `그 시즌 서류함에 없는 서류 번호입니다(${r.doc_id})`
    : form.fields.map((fd) => fieldProblem(fd, r[fd.key], skuIds)).filter(Boolean).join(" · ") || null;
}
/**
 * 형식이 틀린 기록만 빼고 나머지 판단은 그대로 둔다(처음 보는 서류 양식에서 기록 하나가 틀려도 그 턴의 나머지 기록은 들어가게).
 * 정책·조치·넘기기는 빼지 않는다(planFits가 지금처럼 멈춘다). dropped: 뺀 기록마다 「records N번째(서류 번호): 문제」
 */
export function dropBadRecords(plan, { inbox, skus }) {
  const forms = new Map((inbox?.forms ?? []).map((f) => [f.type, f]));
  const docIds = new Set((inbox?.docs ?? []).map((d) => d.id));
  const skuIds = new Set((skus ?? []).map((s) => s.sku_id));
  const dropped = [];
  const records = (plan.records ?? []).filter((r, i) => {
    const bad = recordProblem(r, forms, docIds, skuIds);
    if (bad) dropped.push(`records ${i + 1}번째(${r?.doc_id ?? "서류 번호 없음"}): ${bad}`);
    return !bad;
  });
  return { plan: dropped.length ? { ...plan, records } : plan, dropped };
}
export function planFits(plan, { inbox, skus }, defs) {
  const forms = new Map((inbox?.forms ?? []).map((f) => [f.type, f]));
  const docIds = new Set((inbox?.docs ?? []).map((d) => d.id));
  const skuIds = new Set((skus ?? []).map((s) => s.sku_id));
  const unscheduled = new Set((skus ?? []).filter((s) => s.scheduled === false).map((s) => s.sku_id));
  for (const [i, r] of plan.records.entries()) {
    const bad = recordProblem(r, forms, docIds, skuIds);
    if (bad) return `records ${i + 1}번째: ${bad}`;
  }
  for (const [i, h] of (plan.handoffs ?? []).entries()) {
    const bad = handoffProblem(h, docIds, forms, skuIds);
    if (bad) return `handoffs ${i + 1}번째: ${bad}`;
  }
  const badL = Object.entries(plan.levers).find(([, v]) => !SCALAR(v));
  if (badL) return `levers.${badL[0]}의 값은 숫자·글자·true·false·null 가운데 하나입니다`;
  // 정책의 이름·범위·선택지(defs.levers). null은 이 턴에 넣은 값을 놓는 것이라 늘 된다
  const leverDef = new Map((defs?.levers ?? []).map((d) => [d.key, d]));
  if (leverDef.size) for (const [key, value] of Object.entries(plan.levers)) {
    const bad = leverProblem(leverDef.get(key), key, value);
    if (bad) return `levers.${key}: ${bad}`;
  }
  const defOf = new Map((defs?.actions ?? []).map((d) => [d.key, d]));
  for (const [i, a] of plan.actions.entries()) {
    const bad = actionProblem(defOf.get(a.type), a, skuIds, unscheduled);
    if (bad) return `actions ${i + 1}번째: ${bad}`;
  }
  return null;
}

// handle을 따로 된 스레드에서 부른다(main이 쓴다). 시간 한도로 signal이 끊기면 스레드를 끝내므로 동기 계산(끝나지 않는 반복 포함)도 멈춘다.
// 같은 프로세스에서 부르면 타이머와 handle이 한 줄로 돌아, 오래 걸리는 동기 계산은 한도를 넘겨도 끝날 때까지 기다린다.
// 스레드는 부를 때마다 소스 파일을 새로 읽는다. hash(시작할 때 잰 소스의 해시)를 주면 스레드를 만들기 전에 다시 재서, 달라졌으면 돌리지 않는다:
// 도는 중에 고친 코드가 호출마다 싣는 옛 해시로 나가지 않게 한다. 오류의 code는 CODE_CHANGED이고 프로그램은 거기서 멈춘다
export const CODE_CHANGED = "CODE_CHANGED";
export function workerHandle(moduleUrl = import.meta.url, { hash = null } = {}) {
  return (input, { signal, deadline } = {}) =>
    new Promise((ok, no) => {
      if (hash && sourceHash() !== hash) return void no(Object.assign(new Error("실행 중에 소스 파일이 변경되었습니다"), { code: CODE_CHANGED }));
      const w = new Worker(new URL(import.meta.url), { workerData: { strataHandle: String(moduleUrl), input, deadline } });
      const stop = () => void w.terminate();
      signal?.addEventListener("abort", stop, { once: true });
      const end = (fn) => (x) => (signal?.removeEventListener("abort", stop), w.terminate(), fn(x));
      w.once("message", end((m) => (m.ok ? ok(m.value) : no(new Error(m.error)))));
      w.once("error", end(no));
      w.once("exit", (code) => no(new Error(`handle 스레드가 종료되었습니다. 종료 코드 ${code}`)));
    });
}
if (!isMainThread && workerData?.strataHandle) {
  try {
    const fn = workerData.strataHandle === import.meta.url ? handle : (await import(workerData.strataHandle)).handle;
    parentPort.postMessage({ ok: true, value: await fn(workerData.input, { signal: new AbortController().signal, deadline: workerData.deadline }) });
  } catch (e) {
    parentPort.postMessage({ ok: false, error: e?.message ?? String(e) });
  }
}

// handle을 시간 한도 안에서 부르고 돌려준 것의 형식을 본다. 시간을 넘기면 signal로 그만두라고 알리고 실패로 친다
// 돌려주는 것에 kind(턴 보고의 handle: ok · failed · timeout · invalid)와 ms(판단에 걸린 시간)를 붙인다
async function handleSafe(handleFn, input, ms, log, label, defs) {
  const ctl = new AbortController();
  let timer, late = false;
  const t0 = Date.now();
  const r = await attempt(log, label, () =>
    Promise.race([
      Promise.resolve().then(() => handleFn(input, { signal: ctl.signal, deadline: t0 + ms })),
      new Promise((_, no) => {
        timer = setTimeout(() => ((late = true), ctl.abort(), no(new Error(`${Math.round(ms / 1000)}초 안에 끝나지 않았습니다`))), ms);
      }),
    ]).finally(() => clearTimeout(timer)),
  );
  const took = Date.now() - t0;
  if (!r.ok) return { ...r, kind: late ? "timeout" : "failed", ms: took };
  const shape = planProblem(r.value);
  if (shape) {
    log(`  ${label}: 판단 결과 형식 오류. ${shape}`);
    return { ok: false, kind: "invalid", ms: took };
  }
  // 형식이 틀린 기록은 그 기록만 빼고 넣는다. 뺀 자리는 담당자가 평소대로 넣는다
  const { plan, dropped } = dropBadRecords(r.value, input);
  for (const d of dropped.slice(0, DROP_SHOWN)) log(`  ${label}: 형식이 맞지 않는 기록을 제외하고 넣습니다. ${d}`);
  if (dropped.length > DROP_SHOWN) log(`  ${label}: 그 밖에 형식이 맞지 않는 기록 ${dropped.length - DROP_SHOWN}건도 제외했습니다`);
  const bad = planFits(plan, input, defs);
  if (bad) {
    log(`  ${label}: 판단 결과 형식 오류. ${bad}`);
    return { ok: false, kind: "invalid", ms: took };
  }
  return { ...r, value: plan, kind: "ok", ms: took, dropped: dropped.length };
}

// handle 하나의 시간 한도. 닫히는 때(deadline)가 있으면 그때까지 남은 시간을 남은 턴 수로 나눈 몫에서 넣을 시간을 뺀 것이고, HANDLE_MS를 넘지 않는다
export const handleLimit = ({ deadline, roundsLeft, now = Date.now() }) =>
  deadline ? Math.max(MIN_HANDLE_MS, Math.min(HANDLE_MS, (deadline - now) / Math.max(1, roundsLeft) - WRITE_RESERVE_MS)) : HANDLE_MS;

// memory를 적어 두는 곳. main은 파일, 시험은 메모리
export function memoryStore(init = {}) {
  const data = { ...init };
  return { get: (k) => data[k], set: (k, v) => void (data[k] = v), data };
}
// ns: 접속 주소·팀·판. 그 묶음 안에서만 읽고 쓴다(팀 코드를 바꿔 같은 폴더에서 돌려도 앞 팀의 것을 쓰지 않는다)
export function fileStore(path, ns) {
  let data = {};
  try {
    if (existsSync(path)) data = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    data = {}; // 깨진 파일이면 처음처럼 진행한다
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) data = {};
  const mine = () => (data[ns] && typeof data[ns] === "object" ? data[ns] : {});
  return { get: (k) => mine()[k], set: (k, v) => ((data = { ...data, [ns]: { ...mine(), [k]: v } }), writeFileSync(path, JSON.stringify(data))) };
}

// memory는 (시즌, 세대, 턴)마다 적는다. 세대는 지난 시즌을 1턴으로 되돌린 횟수(state.generation)이고, 세대가 바뀌면 앞 세대의 것은 쓰지 않는다.
// 턴 r의 handle이 받는 것은 r보다 앞선 턴 가운데 가장 늦게 적힌 memory다(같은 턴을 다시 해도 같은 것을 받는다)
function memoryBefore(store, id, generation, index) {
  const kept = store.get(`memory:${id}`);
  if (!kept || kept.generation !== generation) return null;
  const at = Object.keys(kept.rounds ?? {}).map(Number).filter((k) => k < index).sort((a, b) => b - a)[0];
  return at === undefined ? null : kept.rounds[at];
}
function keepMemory(store, id, generation, index, memory) {
  const kept = store.get(`memory:${id}`);
  const rounds = kept && kept.generation === generation ? kept.rounds : {};
  store.set(`memory:${id}`, { generation, rounds: { ...rounds, [index]: JSON.parse(JSON.stringify(memory)) } });
}

// 턴 하나를 읽는다. 서버가 답하지 않으면 쓰기와 같은 법으로 until()까지 다시 읽는다(읽기만 짧게 버티면 서버가 잠깐 몰릴 때 시즌을 통째로 버린다)
const readTries = (client, id, tables, base, log, until) => sure(log, `${id} 읽기`, () => readRound(client, id, tables, base), until);

// handle이 돌려준 것을 지금 턴(index)으로 보낸다. 호출마다 [보낸 건수, 이름, 부르기, 응답 → { added, rejected }]
// 서버의 턴이 다르면(409 ROUND_MISMATCH·SEASON_DONE) 남은 것을 보내지 않고 moved로 알린다.
// 들어갔는지 끝내 알 수 없는 쓰기가 있으면 남은 것을 보내지 않고 unsure로 알린다(그 턴을 닫지 않는다)
async function send(client, id, name, state, plan, index, log, until) {
  const { records = [], levers = {}, actions = [], handoffs = [] } = plan;
  const opt = { expectedRound: index, expectedGeneration: state.generation ?? 0 };
  const calls = [];
  // 기록은 400건씩 묶어 보낸다. 받을 수 있는 기록은 들어가고, 형식이 틀린 기록과 앞 턴에 온 서류의 기록(closed: true)만 응답의 rejected에 몇 번째가 왜 안 되는지와 함께 돌아온다.
  // 같은 자리에 둘 이상 보낸 기록은 마지막 하나만 남는다(거절이 아니다. 대체로 따로 센다)
  for (let i = 0; i < records.length; i += BATCH) {
    const part = records.slice(i, i + BATCH);
    calls.push([part.length, `기록 ${part.length}건`, async (rid) => {
      const res = await client.yearRecords(id, part, withId(opt, rid));
      for (const x of res?.rejected ?? []) log(`${name}: 거절된 기록 ${i + x.index}번째: ${x.error}`);
      return res;
    }, (res) => ({ added: Number(res?.added ?? 0), rejected: (res?.rejected ?? []).filter((x) => !x.closed).length, closed: (res?.rejected ?? []).filter((x) => x.closed).length })]);
  }
  // 넘기기는 기록 다음에(같은 서류에 넣은 기록이 있으면 그 자리는 팀의 기록이 남는다). 맞는 담당인지는 지금 알려 주지 않는다
  for (let i = 0; i < handoffs.length; i += BATCH) {
    const part = handoffs.slice(i, i + BATCH);
    calls.push([part.length, `넘기기 ${part.length}건`, async (rid) => {
      const res = await client.yearHandoffs(id, part, withId(opt, rid));
      for (const x of res?.rejected ?? []) log(`${name}: 거절된 넘기기 ${i + x.index}번째: ${x.error}`);
      return res;
    }, (res) => ({ added: Number(res?.added ?? 0), rejected: (res?.rejected ?? []).filter((x) => !x.closed).length, closed: (res?.rejected ?? []).filter((x) => x.closed).length })]);
  }
  for (const [key, value] of Object.entries(levers)) calls.push([1, `정책 ${key}=${value}`, (rid) => client.yearLever(id, key, value, withId(opt, rid)), () => ({ added: 1, rejected: 0 })]);
  // 상품별 조치는 400건씩 묶어 보낸다. 승인 받지 않은 종류(state.actions에 없는 것)도 보낸다: 서버가 그것만 빼고 나머지를 넣고,
  // 뺀 것은 rejected에 locked: true로 돌려주며 건수를 남긴다(팀 화면 「인계 후 운영」과 검증 결과의 「승인 없음」)
  for (let i = 0; i < actions.length; i += BATCH) {
    const part = actions.slice(i, i + BATCH);
    calls.push([part.length, `상품별 조치 ${part.length}건`, async (rid) => {
      const res = await client.yearActions(id, part, withId(opt, rid));
      for (const x of res?.rejected ?? []) log(`${name}: ${x.locked ? "승인 없음" : "거절"} 상품별 조치 ${i + x.index}번째: ${x.error}`);
      return res;
    }, (res) => ({ added: Number(res?.added ?? part.length), rejected: (res?.rejected ?? []).filter((x) => !x.locked).length, locked: (res?.rejected ?? []).filter((x) => x.locked).length })]);
  }
  let accepted = 0, rejected = 0, replaced = 0, closed = 0, locked = 0;
  for (const [count, label, call, took] of calls) {
    const r = await sure(log, `${name} ${label}`, call, until);
    if (!r.ok && MOVED.has(r.error?.code)) return { accepted, rejected, replaced, locked, moved: true };
    if (r.unsure) return { accepted, rejected, replaced, locked, moved: false, unsure: true };
    // 서버가 받지 않았다. 승인 없음(LEVER_LOCKED)은 따로, 그 밖(형식)은 거절로 세고 다음 것으로 간다
    if (!r.ok) {
      if (r.error?.code === "LEVER_LOCKED") locked += count;
      else rejected += count;
      continue;
    }
    const t = took(r.value);
    const n = Math.min(count, t.added);
    accepted += n;
    rejected += Math.min(count - n, t.rejected);
    locked += Math.min(count - n, t.locked ?? 0);
    closed += t.closed ?? 0;
    replaced += Math.max(0, count - n - t.rejected - (t.locked ?? 0) - (t.closed ?? 0));
  }
  if (replaced) log(`${name}: 같은 항목에 중복으로 보낸 기록 ${replaced}건은 마지막 값으로 대체되었습니다`);
  // 앞 턴에 온 서류의 기록: 그 턴이 닫혀 들어가지 않는다. 실패가 아니다(기록은 서류가 온 턴 안에서만)
  if (closed) log(`${name}: 앞 턴에 온 서류의 기록 ${closed}건은 그 턴이 닫혀 넣지 않았습니다`);
  // 승인 없음: 승인 받지 않은 정책·상품별 조치. 서버가 받지 않아 회사에 적용되지 않았다
  if (locked) log(`${name}: 승인 없음 ${locked}건 · 승인 받지 않은 정책·상품별 조치라 서버가 받지 않았습니다. 넣을 수 있는 것은 state.levers와 state.actions에 있습니다`);
  return { accepted, rejected, replaced, locked, moved: false };
}

// 지난 시즌을 1턴으로 되돌린다(넣은 것도 지워진다). 응답을 못 받았으면 1턴으로 돌아갔는지 서버에 다시 묻는다.
// 돌려주는 것: "wiped" 되돌렸다 · "closed" 닫혀 있다 · "kept" 되돌리지 못한 것을 확인했다 · "unknown" 돌아갔는지 모른다
async function wipeYear(client, id, log) {
  const w = await attempt(log, `${id} 1턴으로 되돌리기`, () => client.yearReset(id));
  if (w.ok) return "wiped";
  if (w.error?.code === "YEARS_CLOSED") return "closed";
  if (w.error?.code === ELSEWHERE) return "elsewhere";
  const c = await attempt(log, `${id} 되돌렸는지 확인`, () => client.years());
  const y = c.ok ? (c.value?.years ?? []).find((x) => x.id === id) : null;
  if (!y || typeof y.decisions !== "number" || typeof y.records !== "number" || !y.round) return "unknown";
  if (y.decisions + y.records > 0 || y.round.index !== 0 || y.round.done) return "kept";
  log(`${id}: 되돌리기 응답은 받지 못했지만 1턴으로 돌아간 것을 확인해 계속 진행합니다`);
  return "wiped";
}

// 턴 하나: handle → 넣기 → 「다음 턴으로」. 돌려주는 것은 그 턴의 줄(건수와 상태)과 시즌이 어디에 있는지
// (next: "done" 끝남 · "read" 다시 읽는다 · "stuck" 넘어가지 못했다 · "unsent" 넣었는지 알 수 없는 것이 있어 닫지 않았다)
async function runRound(client, id, name, input, { handleFn, defs, log, store, limit, until }) {
  const { round, state } = input;
  const label = `${name} ${round.index + 1}턴`;
  const generation = state.generation ?? 0;
  const memory = memoryBefore(store, id, generation, round.index);
  log(`${label}(${round.day}일째): 서류 ${input.inbox.docs.length}건, 그 가운데 새 서류 ${input.fresh.length}건`);
  const judged = await handleSafe(handleFn, { ...input, memory, defs }, limit, log, `${label} handle`, defs);
  // 도는 중에 소스 파일이 바뀌었다: 바뀐 코드를 옛 해시로 돌리지 않는다. 이 턴을 닫지 않고 프로그램을 멈춘다
  if (judged.error?.code === CODE_CHANGED) return { row: { index: round.index, day: round.day, docs: input.inbox.docs.length, fresh: input.fresh.length, accepted: 0, rejected: 0, replaced: 0, locked: 0, status: "코드 바뀜" }, next: "changed" };
  if (!judged.ok) log(`${label}: 판단에 실패해 이 턴에는 아무것도 넣지 않고 다음 턴으로 넘어갑니다. handle의 오류는 바로 위 줄에 있습니다`);
  const sent = judged.ok ? await send(client, id, label, state, judged.value, round.index, log, until) : { accepted: 0, rejected: 0, replaced: 0, locked: 0, moved: false };
  const row = (status, next) => ({ row: { index: round.index, day: round.day, docs: input.inbox.docs.length, fresh: input.fresh.length, accepted: sent.accepted, rejected: sent.rejected, replaced: sent.replaced, locked: sent.locked, status }, next });
  if (sent.moved) {
    log(`${label}: 서버의 턴이 이미 넘어가 있어 이 턴의 입력을 중단하고 서버의 턴에 맞춥니다`);
    return row("턴 어긋남", "read");
  }
  // 넣었는지 알 수 없는 것이 남았으면 이 턴을 닫지 않는다. 닫으면 이 턴의 날에 넣을 기회가 없어진다. memory도 적지 않는다(다시 켜면 이 턴의 handle이 앞 턴의 memory로 다시 돈다)
  if (sent.unsure) {
    log(`${label}: 입력 여부를 확인하지 못한 항목이 있어 이 턴을 닫지 않습니다`);
    return row("넣지 못함", "unsent");
  }
  // memory는 넣기가 다 끝난 뒤, 넘어가기 전에 적는다. 넘어가다 죽어도 다음 턴이 받는다
  if (judged.ok && judged.value.memory !== undefined) keepMemory(store, id, generation, round.index, judged.value.memory);
  // 턴 보고: 이 턴의 판단과 보낸 수를 「다음 턴으로」에 실어 보낸다. 팀 화면의 실행 기록과 운영진 화면에 보이고 점수에는 쓰지 않는다
  const plan = judged.ok ? judged.value : null;
  const report = { handle: judged.kind ?? (judged.ok ? "ok" : "failed"), ...(Number.isFinite(judged.ms) ? { handle_ms: judged.ms } : {}), fresh: input.fresh.length,
    ...(plan ? { sent: { records: plan.records.length, levers: Object.keys(plan.levers).length, actions: plan.actions.length, ...(plan.handoffs?.length ? { handoffs: plan.handoffs.length } : {}) } } : {}), rejected: sent.rejected };
  const moved = await sure(log, `${label} 다음 턴으로`, (rid) => client.yearAdvance(id, round.index, { ...(rid ? { requestId: rid } : {}), expectedGeneration: generation, report }), until);
  const status = !judged.ok ? "판단 실패" : sent.rejected || sent.locked ? "일부만 들어감" : "끝남";
  // 이미 넘어가 있다는 답(응답을 잃고 다시 보낸 것)은 넘어간 것이다. 서버의 턴을 다시 읽어 잇는다
  // 넘어갔는지 모르는 턴은 넣은 결과(would)를 같이 남긴다. 다시 이을 때 서버가 이미 넘어가 있었으면 그 결과로 되살린다
  if (!moved.ok) {
    if (moved.error?.code === ELSEWHERE) return row(status, "elsewhere");
    // 지난 시즌에서 이 턴을 닫기 전에 서버의 턴이 넘어가 있었다: 같은 시즌을 다른 실행(팀원)이 함께 진행했을 수 있다(runSeason이 검증 결과를 우리 것으로 내지 않는다)
    if (MOVED.has(moved.error?.code)) return { ...row(status, "read"), row: { ...row(status, "read").row, moved: true } };
    if (moved.error?.code === "YEARS_CLOSED" || moved.error?.code === "DEADLINE") return row(status, "closed");
    const stuck = row("넘어가지 못함", "stuck");
    return { ...stuck, row: { ...stuck.row, would: status } };
  }
  return row(status, moved.value?.round?.done ? "done" : "read");
}

const roundsLeftOf = (round, of) => (!round ? of : round.done ? 0 : round.of - round.index);
const lineOf = (r) => `${r.index + 1}턴(${r.day}일째): 들어감 ${r.accepted} · 거절 ${r.rejected} · 승인 없음 ${r.locked} → ${r.status}`;

// 시즌 하나. 지난 시즌은 1턴으로 되돌린 뒤 진행하고 끝에 검증을 받는다. 인계 후 시즌은 서버의 지금 턴에서 잇고 되돌리지 않는다
async function runSeason(client, season, { later, deadline, log, tables, base, until, ...rest }) {
  const { id } = season;
  const past = season.practice === true;
  const end = (status, rounds = [], more = {}) => ({ id, name: id, status, rounds, result: null, ...more });
  if (!past && season.round?.done) return end("이미 끝남");
  if (past && season.runs_left === 0) {
    log(`${id}: 이 시즌의 검증 횟수를 모두 사용해 아무것도 변경하지 않았습니다. 앞서 넣은 내용과 그 검증 결과는 그대로 유지됩니다`);
    return end("검증 다 씀");
  }
  if (past) {
    const w = await wipeYear(client, id, log);
    if (w === "closed") return (log(`${id}: 지금은 검증을 받지 않아 건너뜁니다. 까닭은 바로 위 줄에 있습니다`), end("닫혀 건너뜀"));
    if (w === "elsewhere") return (log(PAST_ELSEWHERE_LINE(id)), end(ELSEWHERE_ROW));
    if (w === "kept") return (log(`${id}: 1턴으로 되돌리지 못해 이 시즌을 중단했습니다. 서버에서 확인한 결과 앞서 넣은 내용은 그대로입니다`), end("지우기 실패"));
    if (w === "unknown") return (log(`${id}: 1턴으로 돌아갔는지 확인하지 못해 이 시즌을 중단했습니다. GET /api/years의 round·decisions·records를 확인한 뒤 다시 실행해 주세요`), end("지우기 확인 못함"));
  }
  const rounds = [];
  let name = id;
  // 앞으로 갔는지는 (세대, 턴)으로 본다: 다른 작업자가 되돌리면 세대가 오르고 턴은 다시 0이다. 턴만 견주면 새 세대의 1턴을 멈춘 것으로 잘못 안다
  for (let last = { gen: -1, index: -1 }; ; ) {
    if (deadline && Date.now() >= deadline) return (log(`${name}: 인계 후 시뮬레이션 종료 시각이 지나 중단합니다`), end("시간 끝", rounds, { name }));
    const read = await readTries(client, id, tables, base, log, until);
    // 창이 닫혔다(YEARS_CLOSED)거나 닫히는 때가 지나 보내지 않았다(DEADLINE)면 읽지 못한 것이 아니라 끝난 것이다(「읽지 못함」으로 적지 않고 정상으로 끝낸다)
    // 노트북을 바꿔 켠 때: 앞 노트북이 남긴 실행 자리는 서버가 알려 준 초(Retry-After, 없으면 90초)가 지나면 풀린다. 이 실행에서 한 번만 기다렸다가 다시 묻는다.
    // 앞 실행이 아직 살아 있으면 다시 거절되므로 두 노트북이 같이 돌지는 않는다
    if (!read.ok && read.error?.code === ELSEWHERE && !elsewhereWaited.done) {
      elsewhereWaited.done = true;
      const wait = (Number(read.error.retryAfter) || ELSEWHERE_WAIT_S) + 5;
      if (!deadline || Date.now() + wait * 1000 < deadline) {
        log(`${name}: 다른 노트북이 아직 이 팀의 실행을 잡고 있습니다. 그 노트북의 에이전트를 껐다면 ${wait}초 뒤 이 노트북이 넘겨받습니다. 기다렸다가 한 번 다시 묻습니다`);
        await new Promise((ok) => setTimeout(ok, wait * 1000));
        continue;
      }
    }
    // 지난 시즌(past)은 시즌마다 한 노트북이다: 다른 노트북이 이 시즌을 검증 중이면 이 시즌만 건너뛰고 다음 시즌으로 간다(서버의 말을 그대로 적는다)
    if (!read.ok && read.error?.code === ELSEWHERE) return (log(deadline ? ELSEWHERE_LINE : `${name}: ${read.error.message ?? ELSEWHERE_LINE}`), end(ELSEWHERE_ROW, rounds, { name }));
    if (!read.ok && read.error?.code === "YEARS_CLOSED") return (log(`${name}: 인계 후 시뮬레이션이 종료되어 건너뜁니다`), end("닫혀 건너뜀", rounds, { name }));
    if (!read.ok && read.error?.code === "DEADLINE") return (log(`${name}: 인계 후 시뮬레이션 종료 시각이 지나 중단합니다`), end("시간 끝", rounds, { name }));
    if (!read.ok) return (log(`${name}: 서버 자료를 읽지 못해 이 시즌을 중단했습니다. 넣은 내용은 그대로입니다. 다시 실행하면 서버의 현재 턴부터 이어서 진행합니다`), end("읽지 못함", rounds, { name }));
    const { round, state } = read.value;
    name = state.year?.label ?? id;
    if (round.done) {
      if (!rounds.length) return end("이미 끝남", rounds, { name });
      break;
    }
    if (state.open === false) return (log(`${name}: 닫혀 있어 건너뜁니다`), end("닫혀 건너뜀", rounds, { name }));
    // 서버의 턴이 앞으로 가지 않았으면 같은 턴을 되풀이하지 않고 멈춘다
    const gen = state.generation ?? 0;
    if (gen === last.gen && round.index <= last.index) return (log(`${name}: 서버의 턴이 ${round.index + 1}턴에서 넘어가지 않아 이 시즌을 중단했습니다`), end("넘어가지 못함", rounds, { name }));
    // 되돌린 세대의 턴은 서버에서 지워졌다: 결과 줄도 새 세대부터 다시 센다(앞 세대의 실패가 새 세대의 검증을 막지 않게)
    if (gen !== last.gen && last.gen >= 0) {
      log(`${name}: 그사이 이 시즌이 1턴으로 되돌아갔습니다. 현재 세대는 ${gen}입니다. 이전 세대의 턴 ${rounds.length}개는 삭제되었으며 서버의 ${round.index + 1}턴부터 이어서 진행합니다`);
      rounds.splice(0);
    }
    last = { gen, index: round.index };
    const limit = handleLimit({ deadline, roundsLeft: roundsLeftOf(round) + later.reduce((n, r) => n + roundsLeftOf(r, round.of), 0) });
    const { row, next } = await runRound(client, id, name, read.value, { ...rest, log, limit, until });
    rounds.push(row);
    log(`${name} ${lineOf(row)}`);
    if (next === "elsewhere") return (log(deadline ? ELSEWHERE_LINE : PAST_ELSEWHERE_LINE(name)), end(ELSEWHERE_ROW, rounds, { name }));
    if (next === "stuck") return (log(`${name}: 다음 턴으로 넘어가지 못해 이 시즌을 중단했습니다. 다시 실행하면 이 턴부터 이어서 진행합니다`), end("넘어가지 못함", rounds, { name }));
    if (next === "changed") return (log(`${name}: 실행 중에 소스 파일이 변경되어 중단합니다. 이 턴은 닫지 않았습니다. 다시 실행하면 변경된 코드의 새 해시로 호출합니다`), end("코드 바뀜", rounds, { name }));
    if (next === "unsent") return (log(`${name}: 입력 여부를 확인하지 못한 항목이 있어 이 시즌을 중단했습니다. 턴은 닫지 않았습니다. 다시 실행하면 이 턴부터 이어서 진행합니다`), end("넣지 못함", rounds, { name }));
    if (next === "closed") return (log(`${name}: 인계 후 시뮬레이션이 종료되어 다음 턴으로 넘기지 못했습니다. 넣은 내용은 그대로 채점됩니다`), end("닫혀 건너뜀", rounds, { name }));
    if (next === "done") break;
  }
  // 지난 시즌인데 우리가 닫지 않은 턴이 넘어가 있었다: 같은 시즌을 팀원의 다른 실행이 함께 진행해 두 입력이 섞였을 수 있다. 검증 결과를 우리 것으로 내지 않는다
  if (past && rounds.some((r) => r.moved || r.status === "턴 어긋남")) {
    log(`${name}: 이 시즌을 진행하는 동안 다른 실행이 턴을 넘겼습니다. 팀원이 같은 시즌을 함께 실행했다면 두 입력이 섞였으므로 검증 결과를 받지 않았습니다. 한 사람만 다시 실행해 주세요`);
    return end("다른 실행과 겹침", rounds, { name, ended: true });
  }
  const bad = rounds.find((r) => r.status !== "끝남");
  // 검증은 지난 시즌에서만 된다. 판단에 실패한 턴이 있으면 검증 횟수를 쓰지 않는다. 인계 후 4개 시즌의 결과는 운영진이 공개할 때까지 보이지 않는다
  if (!past || rounds.some((r) => r.status === "판단 실패")) return end(bad?.status ?? "끝남", rounds, { name, ended: true });
  // 팀원이 같은 시즌을 먼저 검증하고 있으면 차례를 기다린다(서버 202 VERIFY_QUEUED, strata.mjs yearResult가 같은 요청 id로 다시 부른다)
  let told = -1;
  const onQueued = (q) => q.ahead !== told && (told = q.ahead, log(`${name}: 같은 시즌의 앞 검증을 기다리는 중입니다 · 앞에 ${q.ahead}건(횟수는 쓰지 않습니다)`));
  const checked = await sure(log, `${name} 검증`, (requestId) => client.yearResult(id, { onQueued, requestId }), until);
  if (!checked.ok) return end("검증 실패", rounds, { name, ended: true });
  const result = checked.value;
  // 검증은 기록 종류마다 틀림을 뺀 비율(net_pct: 맞은 수 − 틀린 수를 넣어야 할 수로 나눈 것, 10% 단위)을 그때 사람이 넣은 기록의 같은 비율과 나란히 준다.
  // 맞은 비율(right_pct)만 보면 후보를 넓게 넣을수록 좋아 보이지만 서류 처리 점수는 내려간다
  const staff = new Map((result.staff ?? []).map((x) => [x.type, x.net_pct ?? x.right_pct]));
  // 틀림은 우리가 넣은 기록의 틀림이다. 우리가 비운 자리에 담당자가 넣은 기록은 맞든 틀리든 우리 기록으로 세지 않는다
  log(`${name}: 서류 처리 틀림을 뺀 비율 ${(result.filing ?? []).map((x) => `${x.system} ${x.net_pct ?? x.right_pct}%(맞음 ${x.right_pct}% · 틀림 ${x.wrong_pct ?? 0}% · 당시 담당자 ${staff.get(x.type) ?? 0}%)`).join(" · ")}, 남은 검증 ${result.runs_left}회`);
  if (result.filing_bundles) log(`${name}: 묶음별 틀림을 뺀 비율 ${result.filing_bundles.map((x) => `${x.label} ${x.net_pct}%`).join(" · ")}`);
  // 묶음이 무엇인지(평가표 「서류 처리」와 같은 말, 12-03 리허설 판 31 R31-13: 「평소와 다른 서류」가 무엇인지 출력에 없었다)
  if (result.filing_bundles) log(`  ${BUNDLE_NOTE}`);
  // 세 줄의 낱말(결과 공개 뒤 인계 후 운영에 나오는 같은 세 줄)과 뒤 두 줄의 금액, 상품별 조치 종류마다의 금액(그 종류만 뺐을 때와 견준 차이), 결과 칸(이번 검증 · 그때 실제)
  const SAY = { gain: "이익", same: "비슷", loss: "손해" };
  const eok = (x) => (typeof x === "number" ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${(Math.abs(x) / 1e8).toFixed(2)}억` : "—");
  // 남긴 정책으로의 금액은 오지 않는다(있으면 세 줄을 더해 그 시즌의 그대로 둔 회사와 견준 차이가 나온다). 빈칸으로 두지 않고 까닭과 견줄 곳을 적는다
  const said = (k) => `${SAY[result.effect[k]]}${typeof result.won?.[k] === "number" ? ` ${eok(result.won[k])}` : k === "left" ? "(금액은 주지 않음. 남긴 정책 값끼리의 크기는 이번 시즌 확정 결과에서 견준다)" : ""}`;
  if (result.effect) log(`${name}: 남긴 정책으로 ${said("left")} · 운영 수칙과 에이전트의 정책으로 ${said("rules")} · 에이전트의 상품별 조치로 ${said("actions")}`);
  // 세 줄이 저마다 무엇과 견준 것인지(R31-13: 「남긴 정책으로 비슷」이 무엇과 비슷한지 몰랐다)
  if (result.effect) log(`  ${EFFECT_NOTE}`);
  const kinds = (result.tool?.actions ?? []).filter((a) => a.won !== undefined);
  // 달라진 상품이 0개인 종류에 서버가 확인한 까닭(idle)
  const IDLE = { size_curve: "재배분은 상품당 한 번, 사이즈 커브 「정상가 판매일」로 시즌 첫날 이미 재배분", rebalanced: "재배분은 상품당 한 번, 이미 재배분됨", no_reorder: "넣은 날부터 정기 리오더가 나가지 않음" };
  if (kinds.length) log(`${name}: 상품별 조치 종류마다 ${kinds.map((a) => `${a.key} 상품 ${a.skus}개${typeof a.touched === "number" ? ` · 달라진 상품 ${a.touched}개${a.touched === 0 && IDLE[a.idle] ? `(${IDLE[a.idle]})` : ""}` : ""} ${a.won === null ? "계산하지 않음" : eok(a.won)}`).join(" · ")}`);
  const cells = (c) => `남은 재고 ${c.ending_inventory_units.toLocaleString()}장 · 품절 상품·날 ${c.stockout_sku_days.toLocaleString()} · 검품 대기 최대 ${c.stuck_max.toLocaleString()}장`;
  if (result.outcome) log(`${name}: 이번 검증 ${cells(result.outcome)}${result.actual ? ` / 그때 실제 ${cells(result.actual)}` : " / 당시 기록 없음"}`);
  // 조치를 하나도 넣지 않아도 두 칸이 다른 까닭(12-03 리허설 R30-17: 품절 1,077 ↔ 716을 보고 까닭을 몰랐다)
  if (result.outcome && result.actual) log(`  ${OUTCOME_NOTE}`);
  // 시즌 중에 낸 리오더가 들어온 날과 그 상품의 시즌 끝 남은 재고(수량과 날만). 시즌 막바지에 들어오거나 시즌 안에 못 들어온 물량은 팔리지 못하고 남는다
  const late = (result.reorder_arrivals ?? []).slice(0, 5);
  const KIND = { reorder: "정기 리오더", reorder_now: "지금 리오더" };
  if (late.length) log(`${name}: 리오더가 들어온 날(시즌 ${result.season_days}일) ${late.map((a) => `${a.name}(${a.factory ?? a.sku_id}, 공장 ${a.lead_days}일) ${a.reorders.map((o) => `${KIND[o.kind]} ${o.qty.toLocaleString()}장 ${o.in_day >= result.season_days ? "시즌 안에 못 들어옴" : `${o.in_day}일째`}`).join(", ")} · 시즌 끝 남은 재고 ${a.ending_units.toLocaleString()}장`).join(" / ")}`);
  return end(bad?.status ?? "끝남", rounds, { name, result, ended: true });
}

// 이번 시즌 첫날의 상품 상태(base). 다른 요청이 계산 중이라 바로 앞 값(stale)이면 서버가 답하지 않은 것과 같이 잠시 뒤 다시 읽는다
const readBase = (client, log, until) =>
  sure(log, "이번 시즌 상품 읽기", async () => {
    const body = await client.skus();
    if (body?.stale === true) throw new Error("다른 요청이 계산 중이어서 직전 값 stale을 받았습니다");
    return { skus: skuList(body) };
  }, until);

/**
 * 시즌마다 턴을 진행한다: 읽고, handle을 부르고, 나온 기록과 정책·조치를 그 턴으로 넣고, 「다음 턴으로」를 부른다. 지난 시즌이면 끝에 검증 결과도 받는다.
 *   seasons  GET /api/years의 시즌 줄 [{ id, practice, round, runs_left }]. practice가 true면 지난 시즌이다(1턴으로 되돌린 뒤 돈다)
 *   store    memory를 적는 곳(기본은 메모리)
 *   deadline 이 시각(밀리초)까지 끝내야 한다(go: 시뮬레이션이 닫히는 때). handle 하나의 시간 한도를 남은 턴 수로 나눠 정한다
 * 돌려주는 것: [{ id, name, status, rounds: [{ index, day, docs, fresh, accepted, rejected, replaced, locked, status }], result }]
 *   resendMs 닫히는 때가 없을 때(past) 들어갔는지 모르는 쓰기를 같은 요청 id로 다시 보내 보는 시간. deadline이 있으면 그때까지 다시 보낸다
 *   accepted 서버가 받은 기록·정책·조치 건수, rejected 서버가 받지 않은 건수(형식이 틀린 기록), replaced 같은 자리에 겹쳐 보내 마지막 것으로 대체된 기록,
 *   locked   승인 받지 않은 정책·상품별 조치라 서버가 받지 않은 수(승인 없음)
 *   턴의 status 「끝남」 「일부만 들어감」 「판단 실패」(handle이 실패했거나 형식이 틀리거나 시간을 넘겨 그 턴에는 넣지 않고 넘어갔다)
 *          「턴 어긋남」(서버의 턴이 이미 넘어가 있어 넣던 것을 멈췄다) 「넘어가지 못함」(「다음 턴으로」가 실패했다)
 *          「넣지 못함」(서버가 몰리거나 응답이 없어 들어갔는지 끝내 알 수 없는 것이 있다. 그 턴을 닫지 않고 그 시즌을 멈췄다. 다시 켜면 그 턴부터 잇는다)
 *          「코드 바뀜」(도는 중에 소스 파일이 바뀌었다. 그 턴을 닫지 않고 남은 시즌도 돌리지 않는다. 다시 켜면 새 해시로 나간다)
 *   시즌의 status 턴이 모두 「끝남」이면 「끝남」, 아니면 처음 어긋난 턴의 상태. 그 밖에 「이미 끝남」(서버에서 이미 끝난 시즌) 「닫혀 건너뜀」 「읽지 못함」(서버가 그 시즌의 몫 동안 답하지 않았다) 「시간 끝」
 *          지난 시즌에는 「검증 다 씀」 「검증 실패」(넣었지만 검증을 받지 못했다) 「지우기 실패」 「지우기 확인 못함」(1턴으로 되돌리지 못해 멈췄다)
 * handle은 (입력, { signal, deadline })로 불린다. deadline은 남은 기간이 아니라 이 컴퓨터의 마감 절대 시각(밀리초)이다. 시간 한도를 넘기면 signal이 abort된다
 */
export async function run(client, { seasons, handle: handleFn = handle, tables = TABLES, log = console.log, store = memoryStore(), deadline = null, resendMs = RESEND_MS }) {
  // 들어갔는지 모르는 쓰기를 다시 보내 보는 끝: 닫히는 때가 없으면 처음 보낸 때에서 resendMs 뒤.
  // 닫히는 때가 있으면 시즌마다 제 몫(시즌을 시작할 때 남은 시간 ÷ 남은 시즌 수)까지다: 쓰기 하나가 끝까지 막혀도 뒤 시즌이 돌 시간을 잃지 않는다
  const untilOf = (left) => {
    if (!deadline) return () => Date.now() + resendMs;
    const end = Date.now() + (deadline - Date.now()) / Math.max(1, left);
    return () => end;
  };
  // 이번 시즌 첫날의 상품 상태와 상품별 조치의 양식(GET /api/definitions)은 한 번만 읽는다. 이것 없이는 어느 시즌도 돌 수 없으니
  // 서버가 답하지 않으면 닫히는 때까지(past는 resendMs) 기다린다. 끝내 못 읽으면 아무것도 바꾸지 않고 멈춘다
  const first = deadline ? () => deadline : () => Date.now() + resendMs;
  const b = await readBase(client, log, first);
  const d = b.ok ? await sure(log, "정책·조치 양식 읽기", () => client.definitions(), first) : { ok: false };
  if (!b.ok || !d.ok) {
    log(`${b.ok ? "정책·조치 양식" : "이번 시즌 상품 상태"}를 읽지 못해 어느 시즌도 변경하지 않았습니다. 다시 실행해 주세요`);
    return seasons.map(({ id }) => ({ id, name: id, status: "읽지 못함", rounds: [], result: null }));
  }
  const out = [];
  for (const [i, season] of seasons.entries()) {
    // 소스 파일이 바뀌어 멈췄으면 남은 시즌도 돌리지 않는다
    // 다른 노트북은 인계 후 시즌(go)에서만 남은 시즌을 멈춘다. 지난 시즌은 시즌마다 한 노트북이라 다른 시즌은 그대로 검증한다
    if (out.at(-1)?.status === "코드 바뀜" || (deadline && out.at(-1)?.status === ELSEWHERE_ROW)) out.push({ id: season.id, name: season.id, status: out.at(-1).status, rounds: [], result: null });
    else out.push(await runSeason(client, season, { handleFn, tables, base: b.value.skus, defs: d.value, log, store, deadline, until: untilOf(seasons.length - i), later: seasons.slice(i + 1).map((s) => s.round) }));
  }
  // 멈춘 시즌은 까닭이 무엇이든(읽지 못함, 넣지 못함, 넘어가지 못함 …) 시간이 남았으면 서버의 지금 턴부터 한 번 더 잇는다. 닫지 않은 턴이면 그 턴의 날에 그대로 넣고,
  // 「다음 턴으로」의 응답만 잃어 서버는 넘어가 있었으면 그 다음 턴부터 한다. 잇지 않는 것은 끝난 시즌과 STAY_STOPPED뿐이다
  // (이을 까닭을 하나하나 늘어놓지 않는다: 넘어가지 못함·읽지 못함처럼 새 까닭이 생겨도 빠지지 않게)
  const stopped = out.flatMap((y, i) => (!deadline || y.ended || STAY_STOPPED.has(y.status) ? [] : [i]));
  for (const [k, i] of stopped.entries()) {
    if (Date.now() + RESEND_WAIT_MS >= deadline) break; // 다시 하기 한 번 쉴 시간도 안 남았으면 잇지 않는다
    log(`${out[i].name}: 시간이 남아 중단된 턴부터 다시 진행합니다`);
    const again = await runSeason(client, seasons[i], { handleFn, tables, base: b.value.skus, defs: d.value, log, store, deadline, until: untilOf(stopped.length - k), later: [] });
    out[i] = resumed(out[i], again);
  }
  // would와 ended는 다시 이을 때만 쓰는 칸이다. 돌려주는 결과에는 싣지 않는다
  const result = out.map(({ ended, ...y }) => ({ ...y, rounds: y.rounds.map(({ would, ...r }) => r) }));
  if (result.length) log(["끝:", ...result.flatMap((y) => [`${y.name} ${y.status}`, ...y.rounds.map((r) => `  ${lineOf(r)}`)])].join("\n"));
  // 시뮬레이션이 닫혀 멈춘 시즌이 있으면 다시 켜는 법을 한 줄로(11-29 사고 연습: 운영진이 일찍 끝냈다가 다시 열었을 때 --keep까지 모두 끝나 있어 팀이 다시 켜야 하는 줄 몰랐다)
  if (deadline && result.some((y) => y.status === "닫혀 건너뜀")) log(CLOSED_AGAIN_LINE);
  return result;
}

// 다시 이은 결과를 앞 결과에 잇는다. 멈췄던 턴(다시 돈 턴)만 빼고 앞 턴의 줄은 실패한 것까지 남기고, 시즌의 상태도 앞 턴의 실패를 지우지 않는다
// (「끝남」인 줄만 남기면 앞 턴의 판단 실패·일부만 들어감이 사라지고 시즌이 「끝남」으로 보고된다)
function resumed(before, again) {
  // 「다음 턴으로」의 응답만 잃고 서버는 넘어가 있었으면(다시 읽은 첫 턴이 그 뒤이거나 시즌이 끝났으면) 그 턴은 넣은 대로 끝난 것이다
  const from = again.rounds[0]?.index ?? (again.status === "이미 끝남" ? Infinity : -1);
  // 멈춘 턴이라도 서버가 그 뒤로 넘어가 있으면 그 턴은 그때 넣은 대로 닫혔다: 넘어가지 못함은 넣은 결과(would)로, 넣지 못함은 그대로(확인 못 한 것이 있다) 남긴다
  const kept = before.rounds.flatMap((r) => (!STOP_ROW.has(r.status) ? [r] : from > r.index ? [r.would ? { ...r, status: r.would } : r] : []));
  const rounds = [...kept, ...again.rounds];
  const done = again.status === "끝남" || again.status === "이미 끝남";
  const bad = rounds.find((r) => r.status !== "끝남");
  return { ...again, rounds, status: done ? (bad?.status ?? "끝남") : again.status };
}
// 시뮬레이션이 닫혀 남은 턴을 하지 못하고 끝냈을 때의 안내. 닫힌 뒤에는 --keep도 다시 켜지 않는다(종료 코드 0)
export const CLOSED_AGAIN_LINE = "인계 후 시뮬레이션이 닫혀 남은 턴을 하지 못한 시즌이 있습니다. 운영진이 시뮬레이션을 다시 열면 같은 명령(node agent.mjs go)으로 다시 실행해 주세요. --keep도 스스로 다시 켜지 않습니다. 다시 실행하면 끝난 턴은 건너뛰고 멈춘 턴부터 이어서 진행합니다";
// 그 턴에서 시즌이 멈춘 줄(턴을 닫지 못했다). 다시 이으면 서버의 턴에 따라 다시 돈 줄로 바뀐다
const STOP_ROW = new Set(["넣지 못함", "넘어가지 못함"]);
// 멈췄어도 다시 잇지 않는 시즌: 끝남·이미 끝남(끝났다), 닫혀 건너뜀(서버가 닫았다), 코드 바뀜(바뀐 코드를 옛 해시로 돌리지 않는다), 시간 끝(닫히는 때가 지났다).
// 끝까지 돈 시즌(ended)은 앞 턴에 판단 실패·일부만 들어감이 있어도 잇지 않는다. 그 밖의 상태는 무슨 까닭이든 시간이 남으면 잇는다
const STAY_STOPPED = new Set(["끝남", "이미 끝남", "닫혀 건너뜀", "코드 바뀜", "시간 끝", ELSEWHERE_ROW]);

// 읽을 수 있는 지난 시즌. 어느 시즌을 읽을 수 있는지는 서버가 정하므로 목록에서 고른다
// (구 ERP에 남은 시즌은 구 ERP 조회를 연 뒤에 readable이 된다. 남은 것이 없는 시즌은 읽을 수 없다)
export const readablePast = (list) => list.years.filter((y) => y.practice && y.readable);
// past 출력의 풀이 줄(12-03 리허설 판 31 R31-13, R30-17). 평가표·API 안내와 같은 뜻
export const BUNDLE_NOTE = "평소와 다른 서류는 늦어진 납기, 발주보다 더 실리거나 덜 실린 입고, 달라진 계약 조건, 협찬 대장에 넣는 셀럽 착용처럼 평소 값과 다른 내용이 적힌 서류입니다. 나머지는 평소 서류입니다. 어느 서류가 어느 묶음인지는 알려 주지 않습니다";
export const EFFECT_NOTE = "세 줄은 차례로 견준 차이입니다. 남긴 정책으로 = 아무것도 바꾸지 않았을 때와, 운영 수칙과 에이전트의 정책으로 = 남긴 정책만 둔 시즌과, 에이전트의 상품별 조치로 = 정책까지만 넣은 시즌과 견줍니다. 「비슷」은 그 차이가 그 시즌 순매출에 견주어 아주 작다는 뜻입니다";
export const OUTCOME_NOTE = "두 칸 모두 올해 상품 목록으로 다시 계산한 값입니다. 「그때 실제」에는 그 시즌 회사가 한 정책과 조치(state의 did, did_actions)가 들어 있고, 「이번 검증」은 운영 정책을 회사 기본값에서 시작합니다. 그래서 아무것도 넣지 않아도 두 칸은 다릅니다. 검품 대기 최대는 시즌 중 대기가 가장 많았던 하루의 장수입니다";
// 목록에는 있지만 past로 돌리지 않는 지난 시즌과 그 까닭(R31-13: s19·s20이 readable false인데 남은 검증 20회라 무슨 뜻인지 몰랐다)
export const closedPastLine = (y) =>
  y.source === "memory"
    ? `${y.id}: 당시 서류가 남아 있지 않아 past로 돌리지 않습니다(readable false). 남은 ${y.runs_left ?? "?"}회는 저장한 운영 수칙만 검증할 때 씁니다(「검증」 화면의 수칙 시험표, client.yearResult)`
    : `${y.id}: 아직 읽을 수 없습니다(readable false). 구 ERP 조회가 열리면 past로 돌릴 수 있습니다`;

// 서버 시각과 이 컴퓨터 시계의 차(밀리초, 서버 − 이 컴퓨터). 서버가 window.server_now를 주면 요청이 오간 가운데쯤의 시각으로 본다.
// 닫히는 때(until)는 서버 시각이라, 이 차를 빼서 이 컴퓨터 시계의 시각으로 바꿔 쓴다(노트북 시계가 틀려도 같은 시간을 쓴다)
export const clockSkew = (serverNow, t0, t1) => {
  const at = typeof serverNow === "string" ? Date.parse(serverNow) : NaN;
  return Number.isFinite(at) ? at - (t0 + t1) / 2 : 0;
};

// go: 인계 후 시뮬레이션이 열리기를 기다린다. 열리면 { years, until(이 컴퓨터 시계로 바꾼 닫히는 때) }, 기다려도 소용없으면 null
// 묻는 요청은 짧게(POLL_TIMEOUT_MS) 기다리고 그 안에서 다시 보내지 않는다: 늦거나 끊긴 요청 하나가 열린 때를 지나 붙들지 않게, 고리가 pollMs 뒤에 다시 묻는다.
// 서버가 몰려 Retry-After를 주면(429·503) 그 초만큼 쉰다(pollMs보다 짧게 쉬지는 않는다)
// (12-03 리허설 R32-105: 30초씩 세 번 붙드는 요청에 걸려 열린 뒤 2분 동안 「기다립니다」에 머물렀다. 다시 켜자 바로 1턴을 받았다)
export async function waitForWindow(client, log, pollMs = POLL_MS, timeoutMs = POLL_TIMEOUT_MS) {
  log("인계 후 시뮬레이션이 열리기를 기다립니다");
  const poll = typeof client.polling === "function" ? client.polling(timeoutMs) : client;
  let told = false;
  for (;;) {
    const t0 = Date.now();
    const r = await attempt(log, "시즌 목록 읽기", () => poll.years());
    const t1 = Date.now();
    if (r.ok) {
      const { window: w = {}, reveal } = r.value;
      const skew = clockSkew(w.server_now, t0, t1);
      if (!told && Math.abs(skew) >= 2000) {
        told = true;
        log(`이 컴퓨터의 시계가 서버보다 ${Math.round(Math.abs(skew) / 1000)}초 ${skew < 0 ? "빠릅니다" : "늦습니다"}. 종료 시각은 서버 시각 기준으로 계산합니다`);
      }
      const until = w.until ? Date.parse(w.until) - skew : null;
      if (w.open) return { years: r.value.years.filter((y) => !y.practice), until };
      if (reveal || (until && until <= Date.now())) {
        log("인계 후 시뮬레이션이 이미 종료되었습니다. 대기하지 않고 종료합니다");
        return null;
      }
    } else if (STOP_STATUS.has(r.error?.status)) {
      log(r.error.code === "TOOL_LOCKED" ? "연동 키가 없습니다. IT·데이터 팀장에게 연동 키를 받은 뒤 다시 실행해 주세요" : "팀 코드 STRATA_CODE를 확인해 주세요. 대기해도 해결되지 않는 오류이므로 종료합니다");
      return null;
    }
    const later = !r.ok && r.error?.retryAfter ? r.error.retryAfter * 1000 : 0;
    await new Promise((ok) => setTimeout(ok, Math.max(pollMs, later)));
  }
}

// 이 노트북의 실행 id(x-agent-run). memory 파일 곁에 적어 두어 다시 켜거나 --keep이 다시 켜도 같은 값이라, 내 노트북의 에이전트는 바로 잇는다.
// 파일에는 id와 이 노트북의 이름, 이 폴더의 표식을 같이 적는다. 팀원이 폴더를 저장소로 주고받아 다른 노트북의 파일이 딸려 오거나
// 같은 노트북에서 폴더를 복사해 둘을 켜도 이름이나 폴더가 다르면 새 id를 정한다
// (12-01 팀 플레이 점검: 같은 id를 가진 두 실행은 서버가 한 실행으로 보아, 둘이 같이 go를 켜면 둘 다 받았다)
export function runIdOf(statePath, host = hostname()) {
  const path = `${statePath}.run`;
  const folder = createHash("sha256").update(resolve(path)).digest("hex").slice(0, 12);
  try {
    const [was, at = "", dir = ""] = existsSync(path) ? readFileSync(path, "utf8").trim().split(/\s+/) : [];
    if (/^[A-Za-z0-9_-]{8,64}$/.test(was ?? "") && at === host && (!dir || dir === folder)) return was;
  } catch {
    // 읽지 못하면 새로 정한다
  }
  const id = randomUUID();
  try {
    writeFileSync(path, `${id} ${host} ${folder}`);
  } catch {
    // 적지 못하는 곳이면(STRATA_STATE=/dev/null 등) 이번 실행 동안만 쓴다. 다시 켜면 잠시 뒤에 잇는다
  }
  return id;
}

// 이 프로그램 소스의 sha256. 모든 호출의 x-agent-hash 머리에 실린다. 인계 후 시뮬레이션 동안 코드가 바뀌었는지 운영진이 이 값으로 본다.
// 시작할 때 한 번 재서 싣고, handle을 부를 때마다 다시 재서 견준다(workerHandle). 달라졌으면 멈춘다
export function sourceHash(files = SOURCES) {
  return files.reduce((h, f) => h.update(readFileSync(new URL(f, import.meta.url))), createHash("sha256")).digest("hex");
}

const OK = new Set(["끝남", "이미 끝남", "닫혀 건너뜀"]);

// 서버 없이 handle을 한 번 돌려 본다: 입력 파일(handle이 받는 것과 같은 형식 + defs = GET /api/definitions)을 읽어 go와 같은 스레드·시간 한도·양식 검사를 지난다.
// 아무것도 보내지 않는다. 견본은 practice-data/handle-input-sample.json(형식은 실제와 같고 값은 지어낸 것). 지난 시즌의 실제 입력으로 시험하려면 past를 쓴다
export async function dry(file, { handleFn = workerHandle(import.meta.url), log = console.log } = {}) {
  let input;
  try {
    input = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    log(`입력 파일을 읽지 못했습니다(${file}): ${e.message}`);
    return 1;
  }
  const { defs = null, _about, ...rest } = input ?? {};
  if (!rest.inbox || !Array.isArray(rest.inbox.docs) || !rest.round) {
    log("입력에 round와 inbox.docs가 있어야 합니다. 견본: practice-data/handle-input-sample.json");
    return 1;
  }
  if (!defs) log("입력에 defs(GET /api/definitions)가 없어 상품별 조치의 이름·범위는 보지 않습니다");
  const r = await handleSafe(handleFn, { ...rest, memory: rest.memory ?? null, defs }, HANDLE_MS, log, "dry handle", defs);
  if (!r.ok) {
    log(`판단 실패 · ${r.kind}, ${r.ms}ms: 실제 턴이라면 이 턴에는 아무것도 넣지 않고 다음 턴으로 넘어갑니다`);
    return 1;
  }
  const { records, levers, actions, handoffs = [], memory } = r.value;
  const byType = Object.entries(records.reduce((m, x) => ((m[x.type] = (m[x.type] ?? 0) + 1), m), {})).map(([k, n]) => `${k} ${n}`).join(" · ");
  log(`양식 검사 통과 · ${r.ms}ms${r.dropped ? ` · 형식이 맞지 않는 기록 ${r.dropped}건 제외` : ""}. 보낼 내용: 기록 ${records.length}건${byType ? `(${byType})` : ""} · 정책 ${Object.keys(levers).length}개 · 상품별 조치 ${actions.length}건${handoffs.length ? ` · 넘기기 ${handoffs.length}건` : ""} · memory ${memory === undefined ? "없음" : `${JSON.stringify(memory).length}자`}`);
  return 0;
}

// dump <시즌 id>: 그 시즌 서류함의 서류와 그때 담당자가 넣은 기록(staff_records)을 서류마다 나란히 적은 파일을 만든다.
// 서버에는 아무것도 쓰지 않는다. 서류함은 그 시즌의 지금 턴까지 온 것이다(past를 한 번 돌린 뒤면 세 턴 모두).
// dump가 스스로 되돌리고 턴을 넘겨 세 턴을 모으지 않는다: 같은 팀의 다른 사람이 그 시즌을 past로 돌리는 중이면 그 진행을 지우게 된다.
// 대신 지금 몇 턴까지 적었는지와 나머지를 보는 길을 파일 머리와 출력에 적는다(11-27 플레이 엔지니어 #3: 1턴 서류만 적힌 줄 모르고 2턴의 협찬 서류를 놓쳤다)
// round: GET /years/:id/state의 round({ index, of, done }). 모르면 서류의 턴으로 짐작한다
export function dumpCoverage(id, inbox, round) {
  const docs = inbox?.docs ?? [];
  const of = round?.of ?? 3;
  const upTo = round?.done ? of : round ? round.index + 1 : Math.max(1, ...docs.map((d) => d.round + 1));
  const all = upTo >= of;
  return {
    all,
    line: all
      ? `세 턴의 서류를 모두 적었습니다(${of}턴까지).`
      : `지금 ${upTo}턴이라 ${upTo}턴까지 온 서류만 적었습니다. ${upTo + 1}턴부터의 서류는 아직 서류함에 오지 않았습니다. 세 턴을 모두 보려면 node agent.mjs past ${id}로 이 시즌을 끝까지 실행한 뒤 다시 dump하세요(past는 이 시즌에 넣은 것을 지우고 1턴부터 다시 넣습니다).`,
  };
}
export function dumpText(id, inbox, round) {
  const recs = new Map();
  for (const r of inbox?.staff_records ?? []) recs.set(r.doc_id, [...(recs.get(r.doc_id) ?? []), r]);
  const lines = [`# ${id} 서류함 · 서류 ${(inbox?.docs ?? []).length}건 · 담당자 기록 ${(inbox?.staff_records ?? []).length}건`, "", dumpCoverage(id, inbox, round).line, ""];
  for (const d of inbox?.docs ?? []) {
    lines.push(`## ${d.id} · ${d.round + 1}턴 · ${d.from} · ${d.subject}`, "", "```", d.body, "```", "");
    const rs = recs.get(d.id) ?? [];
    lines.push(rs.length ? "당시 담당자가 넣은 기록:" : "당시 담당자가 넣은 기록: 없음", ...rs.map(({ doc_id, ...r }) => `- ${JSON.stringify(r)}`), "");
  }
  return lines.join("\n");
}
async function dump(id) {
  const client = new Strata({ url: process.env.STRATA_URL, code: process.env.STRATA_CODE });
  const [inbox, state] = await Promise.all([client.yearInbox(id), client.yearState(id)]);
  const out = `dump-${id}.md`;
  writeFileSync(out, dumpText(id, inbox, state?.round));
  console.log(`${out}에 저장했습니다. 서류 ${(inbox?.docs ?? []).length}건 · 담당자 기록 ${(inbox?.staff_records ?? []).length}건`);
  console.log(dumpCoverage(id, inbox, state?.round).line);
  // 지금 턴에 handle이 받는 입력을 그대로 적는다. dry에 넣으면 실제 서류로 양식을 검사한다(memory는 비운다)
  if (state?.round && !state.round.done && state.open !== false) {
    const [skuBody, defs] = await Promise.all([client.skus(), client.definitions()]);
    const input = await readRound(client, id, TABLES, skuList(skuBody));
    const file = `input-${id}.json`;
    writeFileSync(file, JSON.stringify({ ...input, memory: null, defs }, null, 1));
    console.log(`${file}에 지금 턴(${state.round.index + 1}턴)의 handle 입력을 저장했습니다. 실제 서류로 양식을 검사하려면: node agent.mjs dry ${file}`);
  }
  return 0;
}

async function main([mode, ...args]) {
  if (mode === "dump") {
    if (args.length !== 1) {
      console.log("명령: dump <지난 시즌 id>");
      return 1;
    }
    return dump(args[0]);
  }
  if (mode === "dry") {
    if (args.length !== 1) {
      console.log("명령: dry <입력 파일>");
      return 1;
    }
    return dry(args[0]);
  }
  const past = mode === "past";
  if (mode === "go" && args.length === 1 && args[0] === "--keep") return keep();
  if ((!past && mode !== "go") || args.some((a) => a.startsWith("--"))) {
    console.log("명령: past [시즌 id …] | go [--keep] | dry <입력 파일> | dump <지난 시즌 id>");
    return 1;
  }
  if (!process.env.STRATA_URL || !process.env.STRATA_CODE) {
    // 주소나 팀 코드가 없으면 기다려도 풀리지 않는다: --keep도 다시 켜지 않는다(전에는 종료 코드 1이라 --keep이 같은 오류로 끝없이 다시 켰다)
    console.log(`API 주소(STRATA_URL)와 팀 코드(STRATA_CODE)를 찾지 못했습니다. 사전 준비 폴더 안에 키트를 풀었으면 그 폴더의 .env를 읽습니다. 아니면 「연동」 화면에서 복사해 .env에 적어 주세요. 팀 코드는 .env로만 넣습니다(명령줄에 붙이면 같은 컴퓨터의 프로세스 목록에 보입니다)`);
    return EXIT.STOP;
  }
  const hash = sourceHash();
  const statePath = process.env.STRATA_STATE ?? DEFAULT_STATE;
  const client = new Strata({ url: process.env.STRATA_URL, code: process.env.STRATA_CODE, headers: { "x-agent-hash": hash, "x-agent-run": runIdOf(statePath) } });
  console.log(`memory 저장 파일: ${statePath}`);
  // 적어 두는 묶음: 접속 주소 · 팀 · 판(운영진이 판을 새로 열면 바뀐다)
  const me = await firstState(client, past ? RESEND_MS : null);
  const store = fileStore(statePath, JSON.stringify([client.base(), me.team?.id ?? null, me.game?.run ?? null]));
  let seasons, deadline = null, all = null;
  if (past) seasons = readablePast((all = await client.years()));
  else {
    const w = await waitForWindow(client, console.log);
    if (!w) return EXIT.STOP;
    seasons = w.years;
    deadline = w.until;
  }
  if (args.length) {
    // 고른 시즌이 왜 빠졌는지 하나씩 알린다
    if (past) for (const id of args.filter((a) => !seasons.some((y) => y.id === a))) {
      const y = all?.years?.find((x) => x.id === id);
      console.log(!y ? `${id}: 없는 시즌 id입니다. 시즌 id는 ${seasons.map((x) => x.id).join(" · ") || "GET /api/years"} 가운데에서 선택해 주세요`
        : !y.practice ? `${id}: 인계 후 시즌은 검증 past로 실행할 수 없습니다. 인계 후 시뮬레이션이 열리면 go가 그 시즌을 운영합니다`
        : y.source === "memory" ? `${id}: 당시 서류가 남아 있지 않아 에이전트를 돌릴 수 없습니다. 저장한 수칙은 client.yearResult(id)로 검증해 주세요`
        : `${id}: 아직 읽을 수 없는 지난 시즌입니다. 구 ERP 조회가 열려야 읽을 수 있습니다. IT·데이터 팀장에게 용도를 밝히고 요청해 주세요`);
    }
    seasons = seasons.filter((y) => args.includes(y.id));
  }
  if (past) console.log(`남은 검증: ${seasons.map((y) => `${y.id} ${y.runs_left ?? "?"}회`).join(" · ") || "이번에 실행할 지난 시즌이 없습니다"}`);
  if (past && !args.length) for (const y of (all?.years ?? []).filter((x) => x.practice && !x.readable)) console.log(closedPastLine(y));
  // 읽기·다시 보내기·쓰기는 시뮬레이션이 닫히는 때까지만 한다(handle의 시간 한도도 같은 때에서 센다)
  const out = await run(deadline ? client.until(deadline) : client, { seasons, store, deadline, handle: workerHandle(import.meta.url, { hash }) });
  // 모든 시즌이 「끝남」 「이미 끝남」 「닫혀 건너뜀」일 때만 0. 하나라도 다른 상태면 1이다(끝 줄에서 어느 시즌의 어느 턴인지 본다).
  // 코드가 바뀌어 멈췄으면 3(--keep이 다시 켜지 않는다)
  if (out.some((y) => y.status === "코드 바뀜")) return EXIT.CHANGED;
  if (out.some((y) => y.status === ELSEWHERE_ROW)) return EXIT.STOP;
  return out.length && out.every((y) => OK.has(y.status)) ? 0 : 1;
}

// 맨 처음 읽기(누구인지·판): 서버가 답하지 않거나 몰리면(unsure) 쉬었다가 다시 읽는다. go는 시뮬레이션이 열리기를 기다리는 몫이라 끝없이, past는 1분까지.
// 팀 코드·연동 키 거절(401·403)과 그 밖에 답한 거절은 바로 멈춘다. 켜는 순간 와이파이가 한 번 끊겨도 프로그램이 끝나지 않게
async function firstState(client, limitMs) {
  const end = limitMs ? Date.now() + limitMs : Infinity;
  for (let n = 1; ; n++) {
    try {
      return await client.state();
    } catch (e) {
      if (STOP_STATUS.has(e?.status) || !unsure(e) || Date.now() >= end) throw e;
      const pause = Math.min(RESEND_WAIT_MS, 1000 * n);
      console.log(`팀 상태를 읽지 못했습니다: ${e.message}. ${pause / 1000}초 후 다시 읽습니다`);
      await new Promise((ok) => setTimeout(ok, pause));
    }
  }
}

// 종료 코드: 0 모든 시즌 끝 · 1 끝나지 않은 시즌이 있다(다시 켜면 잇는다) · 2 기다려도 풀리지 않는다(팀 코드·연동 키, 시뮬레이션이 이미 끝남) · 3 도는 중에 소스가 바뀌었다
const EXIT = { STOP: 2, CHANGED: 3 };
const KEEP_WAIT_MS = [2_000, 5_000, 10_000, 20_000, 30_000];
// go --keep: go를 따로 된 프로세스로 켜고, 끝나지 않은 채 죽거나(1, 오류로 꺼짐) 멈추면 잠깐 쉬고 다시 켠다. 다시 켜면 서버의 지금 턴부터 잇는다.
// 0(다 끝남)·2(풀리지 않는 거절이나 이미 끝남)·3(코드 바뀜)이면 다시 켜지 않는다. 노트북을 덮거나 절전하면 이 감시도 같이 멈춘다
async function keep() {
  // --keep 자신이 신호로 꺼질 때 까닭을 한 줄 남긴다(12-03 리허설 R32-55: AI 코딩 프로그램의 배경 작업으로 켠 --keep이 로그 없이 종료 코드 144로 꺼졌다).
  // 끄는 신호는 따른다(Ctrl+C·정리). 다시 켤 것이 없으니 따로 연 터미널 창에서 켜 달라고 적는다
  // 지금 돌리는 go도 함께 끈다: 남겨 두면 다시 켠 --keep의 go와 둘이 같은 팀으로 돈다
  let child = null;
  for (const sig of ["SIGTERM", "SIGHUP", "SIGINT"]) {
    process.once(sig, () => {
      try {
        child?.kill(sig);
      } catch {}
      console.log(`--keep: ${sig} 신호를 받아 멈춥니다. 다시 켜려면 따로 연 터미널 창에서 node agent.mjs go --keep을 실행해 주세요(AI 코딩 프로그램의 배경 작업으로 켜면 함께 꺼질 수 있습니다)`);
      process.exit(128 + ({ SIGHUP: 1, SIGINT: 2, SIGTERM: 15 })[sig]);
    });
  }
  for (let n = 0; ; n++) {
    const code = await new Promise((ok) => {
      child = spawn(process.execPath, [fileURLToPath(import.meta.url), "go"], { stdio: "inherit", env: process.env });
      child.on("exit", (c, sig) => ok(sig ? 1 : (c ?? 1)));
      child.on("error", () => ok(1));
    });
    if (code === 0 || code === EXIT.STOP || code === EXIT.CHANGED) {
      if (code === EXIT.CHANGED) console.log("--keep: 소스가 변경되어 다시 실행하지 않습니다. 수정한 코드로 실행하려면 직접 다시 실행해 주세요");
      return code;
    }
    const wait = KEEP_WAIT_MS[Math.min(n, KEEP_WAIT_MS.length - 1)];
    console.log(`--keep: go가 끝나지 않은 채 중단되었습니다. 종료 코드 ${code}. ${wait / 1000}초 후 다시 실행합니다 · ${n + 1}번째`);
    await new Promise((ok) => setTimeout(ok, wait));
  }
}
// 직접 실행했을 때만 실행된다 (import해서 handle·run만 쓸 수도 있다).
// 실행한 경로가 심볼릭 링크를 지나도(예: macOS의 /tmp) 같은 파일로 알아본다: 경로 글자만 견주면 아무것도 하지 않고 0으로 끝났다
const ranDirectly = () => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
};
if (isMainThread && process.argv[1] && ranDirectly()) {
  // 팀 코드가 틀렸거나 연동 키가 없으면(401·403) 기다려도 풀리지 않는다: 2
  process.exit(await main(process.argv.slice(2)).catch((e) => (console.error(e.message), STOP_STATUS.has(e?.status) ? EXIT.STOP : 1)));
}
