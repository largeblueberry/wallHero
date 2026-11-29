// 달력: 1스테이지 = 1달, 3스테이지 = 1분기 = 1계절, 12스테이지 = 1년 (D32). 봄에 시작.
// 단계 0에서는 표시만 한다. 계절 효과(농사, 겨울 혹독함)는 단계 2에서.

export const SEASONS = [
  { name: '봄', icon: '🌸' },
  { name: '여름', icon: '☀️' },
  { name: '가을', icon: '🍂' },
  { name: '겨울', icon: '❄️' },
];

export interface CalendarDate {
  year: number; // 1부터
  season: number; // 0=봄 … 3=겨울
  monthInSeason: number; // 1~3
}

export function calendar(stage: number): CalendarDate {
  const m = Math.max(0, stage - 1);
  const monthOfYear = m % 12;
  return {
    year: Math.floor(m / 12) + 1,
    season: Math.floor(monthOfYear / 3),
    monthInSeason: (monthOfYear % 3) + 1,
  };
}

/** 예: "1년차 🌸 봄 2/3" */
export function calendarLabel(stage: number): string {
  const c = calendar(stage);
  const s = SEASONS[c.season];
  return `${c.year}년차 ${s.icon} ${s.name} ${c.monthInSeason}/3`;
}

export function seasonIcon(stage: number): string {
  return SEASONS[calendar(stage).season].icon;
}
