import { days, itemPlan, summary, today, STATE_LABEL } from "./calc.js";

const APP_VERSION = "2.0.0";
// 노트북에서 편집.bat(server.py)으로 열면 편집 모드, 웹 주소(GitHub Pages)로 열면 보기 전용
const EDIT = ["localhost", "127.0.0.1"].includes(location.hostname);
const $app = document.getElementById("app");
const S = { projects: [], items: [], admin: EDIT };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ICON = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>',
};

function addDays(d, n) {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n));
  return t.toISOString().slice(0, 10);
}
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const stamp = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const itemsOf = (pid) => S.items.filter((i) => i.project_id === pid);

// ---------- 데이터: data.json 하나 ----------
// 보기: 웹 주소의 data.json을 읽음 / 편집: 노트북의 server.py가 data.json에 저장 (backups/에 이전 버전 보관)
let db = { projects: [], items: [] };
const api = {
  load: async () => {
    const r = await fetch("data.json?t=" + Date.now(), { cache: "no-store" });
    db = r.status === 404 ? { projects: [], items: [] } : await r.json();
    if (!r.ok && r.status !== 404) throw new Error("data.json " + r.status);
    return {
      projects: [...db.projects].sort((a, b) => b.created_at.localeCompare(a.created_at)),
      items: [...db.items].sort((a, b) => a.start_date.localeCompare(b.start_date) || a.sort - b.sort),
    };
  },
  save: (table, row) => commit((d) => {
    const i = d[table].findIndex((r) => r.id === row.id);
    if (i >= 0) d[table][i] = { ...d[table][i], ...row };
    else d[table].push({ note: "", status_note: "", status_at: null, ...row, id: crypto.randomUUID(), created_at: new Date().toISOString() });
  }),
  remove: (table, id) => commit((d) => {
    d[table] = d[table].filter((r) => r.id !== id);
    if (table === "projects") d.items = d.items.filter((r) => r.project_id !== id);
  }),
};
async function commit(change) {
  const next = structuredClone(db);
  change(next);
  const r = await fetch("api/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
  if (!r.ok) throw new Error(await r.text() || "저장 서버 응답 없음");
  db = next;
}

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
    ${EDIT ? `<button class="btn primary sm" data-action="publish" title="팀원이 보는 웹 주소에 지금 내용을 올립니다">웹에 게시</button>` : ""}
  </header>`;
}

const chip = (s) => s ? `<span class="chip ${s.state}">${STATE_LABEL[s.state]}${s.state === "warn" || s.state === "late" ? ` ${s.diff}%` : ""}</span>` : `<span class="chip">항목 없음</span>`;
const period = (s) => s ? `${s.start} ~ ${s.end} (${days(s.start, s.end)}일)` : "기간 없음";

function listView() {
  const role = EDIT ? "편집 모드" : "보기 전용";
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
  return `${topbar("프로젝트 관리", `프로젝트 ${S.projects.length}건 · ${role}${db.saved_at ? ` · ${stamp(db.saved_at)} 업데이트` : ""}`)}
  <main class="pad">
    ${S.admin ? `<div class="section-head"><h2>프로젝트</h2><button class="btn primary sm" data-action="project-new">${ICON.plus}프로젝트 추가</button></div>` : ""}
    ${cards ? `<div class="plist">${cards}</div>` : `<div class="empty"><h2>프로젝트가 없습니다</h2>${S.admin ? "<p>위의 [프로젝트 추가]로 시작하세요.</p>" : ""}</div>`}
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

// 웹에 게시: server.py가 deploy-github.ps1을 실행 (GitHub Pages 반영까지 1분 정도)
async function publish() {
  if (!(await confirmBox("지금 내용을 웹에 게시할까요?\n팀원 화면에는 1분쯤 뒤에 반영됩니다."))) return;
  toast("게시하는 중...");
  try {
    const r = await fetch("api/publish", { method: "POST" });
    const t = await r.text();
    if (!r.ok) throw new Error(t);
    toast(/No changes/.test(t) ? "바뀐 내용이 없습니다" : "게시했습니다. 1분쯤 뒤 반영됩니다");
  } catch (e) { toast("게시 실패: " + (e.message || e).slice(0, 200)); }
}

document.addEventListener("click", async (e) => {
  const a = e.target.closest("[data-action]");
  if (!a) return;
  const p = curProject();
  switch (a.dataset.action) {
    case "publish": publish(); break;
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
    case "item-delete":
      if (await confirmBox("이 항목을 삭제할까요?")) write(api.remove("items", a.dataset.id), "삭제했습니다");
      break;
  }
});

async function start() {
  try {
    await refresh();
  } catch (e) {
    $app.innerHTML = `<div class="empty"><h2>불러오지 못했습니다</h2><p>${esc(e.message || e)}</p><button class="btn" onclick="location.reload()">다시 시도</button></div>`;
  }
}

window.addEventListener("hashchange", route);
// 보는 사람이 탭을 다시 볼 때 최신 내용으로
document.addEventListener("visibilitychange", () => { if (!EDIT && document.visibilityState === "visible") refresh().catch(() => {}); });
start();
