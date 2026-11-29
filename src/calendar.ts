// 달력: 1스테이지 = 1달, 스테이지 1 = 3월 (D32, D38).
// 봄 3·4·5월 / 여름 6·7·8월 / 가을 9·10·11월 / 겨울 12·1·2월. 12스테이지 = 1년.

export const SEASONS = [
  { name: '봄', icon: '🌸' },
  { name: '여름', icon: '☀️' },
  { name: '가을', icon: '🍂' },
  { name: '겨울', icon: '❄️' },
];

/** 스테이지 → 실제 달 (1~12) */
export function monthOf(stage: number): number {
  return ((Math.max(1, stage) - 1 + 2) % 12) + 1;
}

/** 실제 달 → 계절 (0=봄 … 3=겨울) */
export function seasonOfMonth(month: number): number {
  return Math.floor(((month + 9) % 12) / 3);
}

export function yearOf(stage: number): number {
  return Math.floor((Math.max(1, stage) - 1) / 12) + 1;
}

/** 예: "3월 · 🌸봄 · 1년차" */
export function calendarLabel(stage: number): string {
  const m = monthOf(stage);
  const s = SEASONS[seasonOfMonth(m)];
  return `${m}월 · ${s.icon}${s.name} · ${yearOf(stage)}년차`;
}

export function seasonIcon(stage: number): string {
  return SEASONS[seasonOfMonth(monthOf(stage))].icon;
}

/** [3, 4] → "3~4월", [5] → "5월" */
export function monthRange(months: number[]): string {
  if (months.length === 0) return '-';
  const a = months[0];
  const b = months[months.length - 1];
  return a === b ? `${a}월` : `${a}~${b}월`;
}
