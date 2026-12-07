import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
import { days, itemPlan, summary, today, STATE_LABEL } from "./calc.js";

const APP_VERSION = "1.0.0";
const params = new URLSearchParams(location.search);
const DEMO = params.has("demo"); // ?demo = 예시 데이터(관리자), ?demo=view = 예시 데이터(열람)
const $app = document.getElementById("app");
const S = { projects: [], items: [], admin: false };
let sb;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ICON = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>',
  logout: '<svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
};

function addDays(d, n) {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n));
  return t.toISOString().slice(0, 10);
}
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const stamp = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const itemsOf = (pid) => S.items.filter((i) => i.project_id === pid);

// ---------- 데이터 ----------
function supabaseApi() {
  const q = async (p) => {
    const { data, error } = await p;
    if (error) {
      // 로그인 만료 → 로그인 화면으로 (onAuthStateChange)
      if (error.code === "PGRST301" || /jwt/i.test(error.message)) await sb.auth.signOut();
      throw error;
    }
    return data;
  };
  return {
    load: async () => {
      const [projects, items] = await Promise.all([
        q(sb.from("projects").select("*").order("created_at", { ascending: false })),
        q(sb.from("items").select("*").order("start_date").order("sort")),
      ]);
      return { projects, items };
    },
    save: (table, row) => q(sb.from(table).upsert(row)),
    remove: (table, id) => q(sb.from(table).delete().eq("id", id)),
    isAdmin: () => q(sb.rpc("is_admin")),
  };
}

function demoApi() {
  const t = today(), D = (n) => addDays(t, n);
  const db = {
    projects: [
      { id: "p1", name: "세경하이테크 P-Film 검사기", note: "LGD 출하", status_note: "제작 공정 진행 중.\n외관 검사 지그 입고 지연(12/9 예정) — 조립 일정 2일 밀림.", status_at: new Date().toISOString(), created_at: "3" },
      { id: "p2", name: "AOI 장비 개조", note: "", status_note: "셋업 완료, 고객 승인 대기", status_at: new Date(Date.now() - 2 * 864e5).toISOString(), created_at: "2" },
      { id: "p3", name: "포장 라인 개선", note: "사내 과제", status_note: "", status_at: null, created_at: "1" },
    ],
    items: [
      { id: "i1", project_id: "p1", name: "설계", start_date: D(-20), end_date: D(-11), progress: 100, note: "", sort: 1 },
      { id: "i2", project_id: "p1", name: "부품 발주/입고", start_date: D(-12), end_date: D(-3), progress: 90, note: "지그 1종 미입고", sort: 2 },
      { id: "i3", project_id: "p1", name: "제작/조립", start_date: D(-4), end_date: D(9), progress: 15, note: "", sort: 3 },
      { id: "i4", project_id: "p1", name: "출하 검사", start_date: D(10), end_date: D(14), progress: 0, note: "포장 출하 Check List", sort: 4 },
      { id: "i5", project_id: "p2", name: "현장 셋업", start_date: D(-15), end_date: D(-5), progress: 100, note: "", sort: 1 },
      { id: "i6", project_id: "p2", name: "고객 승인", start_date: D(-4), end_date: D(3), progress: 80, note: "", sort: 2 },
      { id: "i7", project_id: "p3", name: "현황 조사", start_date: D(-30), end_date: D(-20), progress: 100, note: "", sort: 1 },
      { id: "i8", project_id: "p3", name: "개선안 적용", start_date: D(-19), end_date: D(-1), progress: 100, note: "", sort: 2 },
    ],
  };
  return {
    load: async () => structuredClone(db),
    save: async (table, row) => {
      const list = db[table], i = list.findIndex((r) => r.id === row.id);
      if (i >= 0) list[i] = { ...list[i], ...row };
      else list.unshift({ status_note: "", note: "", created_at: String(Date.now()), ...row, id: crypto.randomUUID() });
    },
    remove: async (table, id) => {
      db[table] = db[table].filter((r) => r.id !== id);
      if (table === "projects") db.items = db.items.filter((r) => r.project_id !== id);
    },
    isAdmin: async () => params.get("demo") !== "view",
  };
}

let api;

// ---------- 창 (품질 앱과 같은 방식, alert/confirm 대신) ----------
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
function sheet(html) {
  closeSheet();
  const o = document.createElement("div");
  o.className = "sheet-overlay";
  o.innerHTML = `<form class="sheet form" role="dialog" novalidate>${html}</form>`;
  o.addEventListener("click", (e) => { if (e.target === o || e.target.closest("[data-close]")) closeSheet(); });
  document.body.appendChild(o);
  o.querySelector("input, textarea")?.focus();
  return o.querySelector("form");
}
function closeSheet() { document.querySelectorAll(".sheet-overlay").forEach((o) => o.remove()); }
function confirmBox(msg) {
  return new Promise((resolve) => {
    const [head, ...rest] = msg.split("\n");
    const o = document.createElement("div");
    o.className = "sheet-overlay";
    o.innerHTML = `<form class="sheet"><div class="sheet-head"><strong>${esc(head)}</strong>${rest.length ? `<small>${rest.map(esc).join("<br>")}</small>` : ""}</div>
      <div class="sheet-actions"><button class="btn primary">확인</button><button type="button" class="btn ghost" data-no>취소</button></div></form>`;
    const done = (v) => { o.remove(); resolve(v); };
    o.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); done(true); });
    o.addEventListener("click", (e) => { if (e.target === o || e.target.closest("[data-no]")) done(false); });
    document.body.appendChild(o);
  });
}

async function write(job, msg = "저장했습니다") {
  try {
    await job;
    closeSheet();
    await refresh();
    toast(msg);
  } catch (e) {
    toast("저장 실패: " + (e.message || e));
  }
}

// ---------- 화면 ----------
async function refresh() {
  Object.assign(S, await api.load());
  route();
}

function route() {
  const m = location.hash.match(/^#\/p\/([^/]+)/);
  const p = m && S.projects.find((x) => x.id === m[1]);
  if (m && !p) { location.hash = "#/"; return; }
  $app.innerHTML = p ? sheetView(p) : listView();
  window.scrollTo(0, 0);
}

function topbar(title, sub, { back = false, right = "" } = {}) {
  return `<header class="topbar">
    ${back ? `<a class="icon-btn" href="#/" aria-label="목록으로">${ICON.back}</a>` : ""}
    <div class="title">${esc(title)}<small>${esc(sub)}</small></div>
    ${right}
    ${DEMO ? "" : `<button class="icon-btn" data-action="logout" aria-label="로그아웃" title="로그아웃">${ICON.logout}</button>`}
  </header>`;
}

const chip = (s) => s ? `<span class="chip ${s.state}">${STATE_LABEL[s.state]}${s.state === "warn" || s.state === "late" ? ` ${s.diff}%` : ""}</span>` : `<span class="chip">항목 없음</span>`;
const period = (s) => s ? `${s.start} ~ ${s.end} (${days(s.start, s.end)}일)` : "기간 없음";

function listView() {
  const role = S.admin ? "관리자" : "열람 전용";
  const cards = S.projects.map((p) => {
    const s = summary(itemsOf(p.id));
    return `<a class="card pcard" href="#/p/${p.id}">
      <div class="pcard-top"><strong>${esc(p.name)}</strong>${chip(s)}</div>
      <div class="period">${period(s)}${p.note ? ` · ${esc(p.note)}` : ""}</div>
      ${s ? `<div class="meter"><span>실적</span><div class="track"><i style="width:${s.actual}%"></i></div><b>${s.actual}%</b></div>
      <div class="meter"><span>계획</span><div class="track plan"><i style="width:${s.plan}%"></i></div><b>${s.plan}%</b></div>` : ""}
      ${p.status_note ? `<div class="pmemo"><span>${esc(p.status_note.split("\n")[0])}</span><small>${p.status_at ? stamp(p.status_at) : ""}</small></div>` : ""}
    </a>`;
  }).join("");
  return `${topbar("프로젝트 관리", `프로젝트 ${S.projects.length}건 · ${role}${DEMO ? " · 예시 데이터" : ""}`)}
  <main class="pad">
    ${S.admin ? `<div class="section-head"><h2>프로젝트</h2><button class="btn primary sm" data-action="project-new">${ICON.plus}프로젝트 추가</button></div>` : ""}
    ${cards ? `<div class="plist">${cards}</div>` : `<div class="empty"><h2>프로젝트가 없습니다</h2>${S.admin ? "<p>위의 [프로젝트 추가]로 시작하세요.</p>" : ""}</div>`}
    ${S.admin ? `<div class="foot"><button class="btn sm" data-action="backup">백업 받기</button> <button class="btn sm" data-action="restore">백업에서 복원</button></div>` : ""}
    <p class="foot">v${APP_VERSION}</p>
  </main>`;
}

function sheetView(p) {
  const items = itemsOf(p.id), s = summary(items);
  const stat = (label, val, cls = "") => `<div class="card stat"><span>${label}</span><b class="${cls}">${val}</b></div>`;
  return `${topbar(p.name, period(s), { back: true, right: S.admin ? `<button class="icon-btn" data-action="project-edit" aria-label="프로젝트 수정" title="프로젝트 수정">${ICON.edit}</button>` : "" })}
  <main class="pad">
    <div class="overview">
      ${stat("실적", s ? s.actual + "%" : "-")}
      ${stat("계획 (오늘 기준)", s ? s.plan + "%" : "-")}
      ${stat("상태", s ? `${STATE_LABEL[s.state]} <small class="small">${s.diff > 0 ? "+" : ""}${s.diff}%</small>` : "항목 없음", s?.state)}
    </div>
    ${p.note ? `<p class="muted small" style="margin:8px 2px 0">${esc(p.note)}</p>` : ""}
    <section class="card memo-box">
      <div class="memo-head"><strong>현재 상황</strong>
        <span class="muted small">${p.status_at ? stamp(p.status_at) + " 수정" : ""}</span>
        ${S.admin ? `<button class="btn sm" data-action="memo-edit">${ICON.edit}작성</button>` : ""}</div>
      <p class="${p.status_note ? "" : "muted"}">${p.status_note ? esc(p.status_note) : "작성한 내용이 없습니다."}</p>
    </section>
    <div class="section-head"><h2>관리 Sheet <span class="muted small">항목 ${items.length}개</span></h2>
      ${S.admin ? `<button class="btn primary sm" data-action="item-new">${ICON.plus}항목 추가</button>` : ""}</div>
    ${items.length ? gantt(items, s) : `<div class="card empty"><h2>항목이 없습니다</h2>${S.admin ? "<p>[항목 추가]로 일정을 넣으세요.</p>" : ""}</div>`}
  </main>`;
}

// 날짜 눈금: 기간이 짧으면 주 단위, 길면 월 단위. 최대 12개만 표시
function ticks(start, total) {
  const out = [];
  if (total <= 60) for (let i = 0; i < total; i += 7) out.push([addDays(start, i), md(addDays(start, i))]);
  else {
    let d = start.slice(0, 8) + "01";
    if (d < start) d = addDays(d, 32).slice(0, 8) + "01";
    for (; days(start, d) <= total; d = addDays(d, 32).slice(0, 8) + "01") out.push([d, `${+d.slice(5, 7)}월`]);
  }
  const k = Math.ceil(out.length / 12);
  return out.filter((_, i) => i % k === 0);
}

function gantt(items, s) {
  const total = days(s.start, s.end), now = today();
  const pos = (d) => ((days(s.start, d) - 1) / total) * 100;
  const tk = ticks(s.start, total);
  const grid = tk.map(([d]) => `<i class="g-tick" style="left:${pos(d)}%"></i>`).join("")
    + (now >= s.start && now <= s.end ? `<i class="g-today" style="left:${pos(now) + 50 / total}%" title="오늘 ${now}"></i>` : "");
  const rows = items.map((it) => {
    const cls = it.progress >= 100 ? "done" : it.progress < itemPlan(it, now) - 10 ? "late" : "";
    return `<div class="g-row item ${S.admin ? "editable" : ""}" ${S.admin ? `data-action="item-edit" data-id="${it.id}"` : ""}>
      <div class="g-name"><strong>${esc(it.name)}</strong>${it.note ? `<small>${esc(it.note)}</small>` : ""}</div>
      <div class="g-date">${it.start_date}</div><div class="g-date">${it.end_date}</div>
      <div class="g-pct">${it.progress}%</div>
      <div class="g-time">${grid}<span class="g-bar ${cls}" style="left:${pos(it.start_date)}%;width:${(days(it.start_date, it.end_date) / total) * 100}%" title="${it.start_date} ~ ${it.end_date} · ${it.progress}%"><i style="width:${it.progress}%"></i></span></div>
    </div>`;
  }).join("");
  return `<div class="card gantt">
    <div class="g-row g-head"><div class="g-colname">항목</div><div class="g-date">시작</div><div class="g-date">종료</div><div class="g-pct">진행률</div>
      <div class="g-time"><div class="g-scale">${grid}${tk.map(([d, l]) => `<span style="left:${pos(d) + 50 / total}%">${l}</span>`).join("")}</div></div></div>
    ${rows}
  </div>
  <div class="legend"><span><i style="background:var(--primary)"></i>진행</span><span><i style="background:var(--ok)"></i>완료</span><span><i style="background:var(--ng)"></i>계획보다 10% 이상 늦음</span><span><i style="background:var(--ng);width:2px"></i>오늘</span></div>`;
}

// ---------- 입력 창 ----------
const curProject = () => S.projects.find((x) => location.hash === `#/p/${x.id}`);

function projectForm(p) {
  const f = sheet(`<div class="sheet-head"><strong>${p ? "프로젝트 수정" : "새 프로젝트"}</strong></div>
    <label class="field"><span>프로젝트명</span><input name="name" value="${esc(p?.name)}" maxlength="100" required></label>
    <label class="field"><span>비고</span><input name="note" value="${esc(p?.note)}" maxlength="200" placeholder="고객사, 설비명 등"></label>
    <div class="sheet-actions"><button class="btn primary">저장</button>
      ${p ? `<button type="button" class="btn danger" data-action="project-delete">프로젝트 삭제</button>` : ""}
      <button type="button" class="btn ghost" data-close>취소</button></div>`);
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = f.name.value.trim();
    if (!name) return toast("프로젝트명을 입력하세요");
    write(api.save("projects", { ...(p ? { id: p.id } : {}), name, note: f.note.value.trim() }));
  });
}

function memoForm(p) {
  const f = sheet(`<div class="sheet-head"><strong>현재 상황</strong><small>${esc(p.name)}</small></div>
    <label class="field"><textarea name="memo" rows="7" maxlength="2000" placeholder="진행 상황, 이슈, 다음 할 일 등">${esc(p.status_note)}</textarea></label>
    <div class="sheet-actions"><button class="btn primary">저장</button><button type="button" class="btn ghost" data-close>취소</button></div>`);
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    write(api.save("projects", { id: p.id, status_note: f.memo.value.trim(), status_at: new Date().toISOString() }));
  });
}

function itemForm(p, it) {
  const t = today();
  const f = sheet(`<div class="sheet-head"><strong>${it ? "항목 수정" : "새 항목"}</strong><small>${esc(p.name)}</small></div>
    <label class="field"><span>항목명</span><input name="name" value="${esc(it?.name)}" maxlength="100" required></label>
    <div class="two">
      <label class="field"><span>시작일</span><input type="date" name="start" value="${it?.start_date || t}" required></label>
      <label class="field"><span>종료일</span><input type="date" name="end" value="${it?.end_date || addDays(t, 6)}" required></label>
    </div>
    <div class="field"><span>진행률 (%)</span><div class="range-row">
      <input type="range" name="pr" min="0" max="100" step="5" value="${it?.progress ?? 0}" aria-label="진행률 막대">
      <input type="number" name="pn" min="0" max="100" value="${it?.progress ?? 0}" aria-label="진행률 숫자"></div></div>
    <label class="field"><span>비고</span><input name="note" value="${esc(it?.note)}" maxlength="200"></label>
    <div class="sheet-actions"><button class="btn primary">저장</button>
      ${it ? `<button type="button" class="btn danger" data-action="item-delete" data-id="${it.id}">항목 삭제</button>` : ""}
      <button type="button" class="btn ghost" data-close>취소</button></div>`);
  f.pr.addEventListener("input", () => { f.pn.value = f.pr.value; });
  f.pn.addEventListener("input", () => { f.pr.value = f.pn.value; });
  f.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = f.name.value.trim(), start = f.start.value, end = f.end.value, pr = Number(f.pn.value);
    if (!name) return toast("항목명을 입력하세요");
    if (!start || !end) return toast("시작일과 종료일을 입력하세요");
    if (end < start) return toast("종료일이 시작일보다 빠릅니다");
    if (!Number.isInteger(pr) || pr < 0 || pr > 100) return toast("진행률은 0~100 사이 정수로 입력하세요");
    const sort = it ? it.sort : Math.max(0, ...itemsOf(p.id).map((x) => x.sort)) + 1;
    write(api.save("items", { ...(it ? { id: it.id } : {}), project_id: p.id, name, start_date: start, end_date: end, progress: pr, note: f.note.value.trim(), sort }));
  });
}

// ---------- 백업 (클라우드 정책 변경·데이터 손실 대비, 노트북에 파일로 보관) ----------
async function backup() {
  try {
    const { projects, items } = await api.load();
    const blob = new Blob([JSON.stringify({ app: "project-board", exported_at: new Date().toISOString(), projects, items }, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `프로젝트관리_백업_${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { toast("백업 실패: " + (e.message || e)); }
}

function restore() {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = ".json,application/json";
  inp.onchange = async () => {
    let d;
    try { d = JSON.parse(await inp.files[0].text()); } catch { return toast("백업 파일을 읽지 못했습니다"); }
    if (d?.app !== "project-board" || !Array.isArray(d.projects) || !Array.isArray(d.items)) return toast("이 프로그램의 백업 파일이 아닙니다");
    // 덮어쓰기(같은 id는 백업 내용으로, 지금만 있는 프로젝트는 그대로 둠)
    if (!(await confirmBox(`백업(${d.exported_at?.slice(0, 10)})에서 복원할까요?\n프로젝트 ${d.projects.length}개, 항목 ${d.items.length}개를 백업 내용으로 덮어씁니다.`))) return;
    write((async () => {
      for (const p of d.projects) await api.save("projects", p);
      for (const it of d.items) await api.save("items", it);
    })(), "복원했습니다");
  };
  inp.click();
}

document.addEventListener("click", async (e) => {
  const a = e.target.closest("[data-action]");
  if (!a) return;
  const p = curProject();
  switch (a.dataset.action) {
    case "logout": await sb.auth.signOut(); break;
    case "project-new": projectForm(); break;
    case "project-edit": projectForm(p); break;
    case "memo-edit": memoForm(p); break;
    case "item-new": itemForm(p); break;
    case "item-edit": itemForm(p, S.items.find((x) => x.id === a.dataset.id)); break;
    case "project-delete":
      if (await confirmBox(`'${p.name}' 프로젝트를 삭제할까요?\n항목 ${itemsOf(p.id).length}개도 함께 삭제되며 되돌릴 수 없습니다.`)) {
        location.hash = "#/";
        write(api.remove("projects", p.id), "삭제했습니다");
      }
      break;
    case "backup": backup(); break;
    case "restore": restore(); break;
    case "item-delete":
      if (await confirmBox("이 항목을 삭제할까요?")) write(api.remove("items", a.dataset.id), "삭제했습니다");
      break;
  }
});

// ---------- 로그인 ----------
function loginView() {
  closeSheet();
  $app.innerHTML = `<form class="card login">
    <h1>프로젝트 관리</h1>
    <p class="muted small" style="margin:0">회사 계정으로 로그인하세요.</p>
    <label class="field"><span>이메일</span><input name="email" type="email" autocomplete="username" required></label>
    <label class="field"><span>비밀번호</span><input name="pw" type="password" autocomplete="current-password" required></label>
    <p class="err" hidden></p>
    <button class="btn primary">로그인</button>
  </form>`;
  const f = $app.querySelector("form"), err = f.querySelector(".err");
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.hidden = true;
    const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.pw.value });
    if (error) { err.textContent = "이메일 또는 비밀번호가 맞지 않습니다."; err.hidden = false; return; }
    start();
  });
}

async function start() {
  try {
    S.admin = await api.isAdmin();
    await refresh();
  } catch (e) {
    $app.innerHTML = `<div class="empty"><h2>불러오지 못했습니다</h2><p>${esc(e.message || e)}</p><button class="btn" onclick="location.reload()">다시 시도</button> ${DEMO ? "" : `<button class="btn ghost" data-action="logout">로그아웃</button>`}</div>`;
  }
}

window.addEventListener("hashchange", route);
// 열람하는 사람이 탭을 다시 볼 때 최신 내용으로
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.projects.length && !document.querySelector(".sheet-overlay")) refresh().catch(() => {}); });

if (DEMO) {
  api = demoApi();
  start();
} else if (!SUPABASE_URL) {
  $app.innerHTML = `<div class="empty"><h2>설정이 필요합니다</h2><p>config.js에 Supabase 주소와 키를 넣으세요.<br>예시 화면: <a href="?demo" style="color:var(--primary)">?demo</a></p></div>`;
} else {
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  api = supabaseApi();
  sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") { Object.assign(S, { projects: [], items: [], admin: false }); loginView(); } });
  const { data } = await sb.auth.getSession();
  data.session ? start() : loginView();
}
