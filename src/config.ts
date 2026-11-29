// 게임 전역 상수와 화면 레이아웃.
// 월드 좌표계: 가로는 항상 WORLD_W(360) 단위로 고정하고, 세로는 기기 화면 비율에 따라 달라진다.

export const WORLD_W = 360;

// 타격 대상 레이어 (비트 마스크). 스킬/포탑은 이 값으로 지상·공중 타격 여부를 결정한다.
export const GROUND = 1;
export const AIR = 2;
export const BOTH = GROUND | AIR;

export const PREP_DAYS = 7;
/** 준비 단계에서 아무것도 안 해도 흘러가는 시간: 실제 N초 = 게임 1일 */
export const SECONDS_PER_DAY = 8;
export const TURRET_SLOTS = 6;
export const MAX_ENEMIES = 4000;

export const layout = {
  scale: 1, // CSS px / 월드 단위
  cssW: 360,
  cssH: 640,
  worldH: 640,
  fieldTop: 44, // 상단 HUD 높이
  wallY: 480, // 성벽 윗면 y
  wallH: 26,
  heroX: WORLD_W / 2,
  heroY: 493,
  statsY: 510, // 성벽 아래 주인공 수치 표시 위치
  buildMinY: 200, // 장애물 설치 가능 영역
  buildMaxY: 464,
};

export function computeLayout(cssW: number, cssH: number, bottomCss: number): void {
  layout.cssW = cssW;
  layout.cssH = cssH;
  layout.scale = cssW / WORLD_W;
  layout.worldH = cssH / layout.scale;
  const bottomWorld = bottomCss / layout.scale;
  layout.wallY = Math.round(layout.worldH - bottomWorld - 74);
  layout.heroY = layout.wallY + layout.wallH / 2;
  layout.statsY = layout.wallY + layout.wallH + 4;
  layout.buildMaxY = layout.wallY - 16;
  layout.buildMinY = Math.max(layout.fieldTop + 70, layout.wallY - 300);
}

const SLOT_X = [28, 82, 134, 226, 278, 332];
export function turretSlotX(slot: number): number {
  return SLOT_X[slot];
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
