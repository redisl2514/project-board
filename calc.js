// 진행률 계산 (설계 문서 "진행률 계산" 참고). 날짜는 "YYYY-MM-DD" 문자열.
const DAY = 86400000;
const ms = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));

export const days = (start, end) => Math.round((ms(end) - ms(start)) / DAY) + 1;

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// 오늘 기준 이 항목이 끝나 있어야 할 비율(0~100)
export function itemPlan(item, now) {
  const p = days(item.start_date, now) / days(item.start_date, item.end_date);
  return Math.min(100, Math.max(0, p * 100));
}

// 항목이 없으면 null
export function summary(items, now = today()) {
  if (!items.length) return null;
  let total = 0, act = 0, plan = 0, start = items[0].start_date, end = items[0].end_date;
  for (const it of items) {
    const d = days(it.start_date, it.end_date);
    total += d;
    act += it.progress * d;
    plan += itemPlan(it, now) * d;
    if (it.start_date < start) start = it.start_date;
    if (it.end_date > end) end = it.end_date;
  }
  const actual = Math.round(act / total), planned = Math.round(plan / total), diff = actual - planned;
  const state = actual >= 100 ? "done" : diff >= 0 ? "ok" : diff > -10 ? "warn" : "late";
  return { actual, plan: planned, diff, state, start, end };
}

export const STATE_LABEL = { done: "완료", ok: "정상", warn: "주의", late: "지연" };
