// 게임 데이터 정의. 밸런스 조정은 대부분 이 파일의 숫자만 바꾸면 된다.
import { AIR, BOTH, GROUND } from './config';

// ───────── 적 ─────────
export const ZOMBIE = 0;
export const GOBLIN = 1;
export const GARGOYLE = 2;
export const DRAGON = 3;

export interface EnemyDef {
  name: string;
  layer: number;
  hp: number;
  speed: number;
  radius: number;
  dps: number; // 성벽/장애물/시설에 주는 초당 피해
  gold: number;
  xp: number;
  color: string;
  sanityDrain: number; // 살아있는 동안 초당 정신력 감소
  note: string;
}

export const ENEMY_DEFS: EnemyDef[] = [
  { name: '좀비', layer: GROUND, hp: 40, speed: 20, radius: 7, dps: 1.6, gold: 2, xp: 1, color: '#6fbf5a', sanityDrain: 0, note: '느리지만 튼튼함' },
  { name: '고블린', layer: GROUND, hp: 18, speed: 48, radius: 5, dps: 1.0, gold: 1, xp: 1, color: '#e0b040', sanityDrain: 0, note: '빠르고 약함' },
  { name: '가고일', layer: AIR, hp: 45, speed: 38, radius: 8, dps: 6, gold: 3, xp: 2, color: '#9aa8c4', sanityDrain: 0, note: '장애물 무시, 포탑을 먼저 노림' },
  { name: '드래곤', layer: AIR, hp: 2200, speed: 14, radius: 26, dps: 30, gold: 120, xp: 40, color: '#d9433b', sanityDrain: 1.5, note: '보스. 보기만 해도 정신력이 깎임' },
];

// ───────── 주인공 스킬 ─────────
export type SkillShape = 'point' | 'circle' | 'line' | 'cone' | 'homing' | 'zone';

export interface SkillDef {
  name: string;
  icon: string;
  shape: SkillShape;
  layer: number;
  mana: number;
  stamina: number;
  cooldown: number;
  damage: number; // cone/zone은 초당 피해
  radius: number; // 폭발 반경, 판정 반경, 장판 반경
  range: number; // cone 사거리, homing 탐색 반경
  angle: number; // cone 반각(rad)
  duration: number;
  count: number;
  slow: number;
  color: string;
  desc: string;
}

type SkillInput = Omit<SkillDef, 'radius' | 'range' | 'angle' | 'duration' | 'count' | 'slow'> & Partial<SkillDef>;
const sk = (d: SkillInput): SkillDef => ({ radius: 0, range: 0, angle: 0, duration: 0, count: 1, slow: 0, ...d });

export const SKILL_DEFS: SkillDef[] = [
  sk({ name: '저격 화살', icon: '🏹', shape: 'point', layer: BOTH, mana: 5, stamina: 2, cooldown: 0.7, damage: 70, radius: 16, color: '#ffffff', desc: '조준점의 적 하나에 강한 피해 (지상+공중)' }),
  sk({ name: '화염구', icon: '☄️', shape: 'circle', layer: GROUND, mana: 12, stamina: 4, cooldown: 1.8, damage: 45, radius: 42, color: '#ff8a3d', desc: '조준점에 떨어져 폭발 (지상만)' }),
  sk({ name: '화염방사기', icon: '🔥', shape: 'cone', layer: GROUND, mana: 16, stamina: 6, cooldown: 4, damage: 70, range: 175, angle: 0.38, duration: 1.5, color: '#ffb347', desc: '조준 방향 부채꼴 화염 1.5초 (지상만)' }),
  sk({ name: '번개창', icon: '⚡', shape: 'line', layer: BOTH, mana: 14, stamina: 5, cooldown: 2.2, damage: 55, radius: 12, color: '#8fd3ff', desc: '조준 방향 일직선 관통 (지상+공중)' }),
  sk({ name: '대공 미사일', icon: '🚀', shape: 'homing', layer: BOTH, mana: 15, stamina: 5, cooldown: 3, damage: 40, range: 150, count: 4, color: '#ff5c8a', desc: '조준점 근처 공중 적을 우선 추적' }),
  sk({ name: '독늪', icon: '☠️', shape: 'zone', layer: GROUND, mana: 18, stamina: 6, cooldown: 7, damage: 22, radius: 50, duration: 5, slow: 0.5, color: '#9b59ff', desc: '조준점에 5초간 독늪 + 감속 (지상만)' }),
];

export const STARTING_SKILLS = [0, 1, 2];
export const MAX_SKILL_LEVEL = 6;

export const skillDamage = (d: SkillDef, lvl: number): number => d.damage * (1 + 0.3 * (lvl - 1));
export const skillCooldown = (d: SkillDef, lvl: number): number => d.cooldown * Math.max(0.55, 1 - 0.08 * (lvl - 1));
export const skillRadius = (d: SkillDef, lvl: number): number => d.radius * (1 + 0.1 * (lvl - 1));
export const skillRange = (d: SkillDef, lvl: number): number => d.range * (1 + 0.08 * (lvl - 1));
export const skillCount = (d: SkillDef, lvl: number): number => d.count + Math.floor((lvl - 1) / 2);

// ───────── 설치 시설 (성벽 위 포탑) ─────────
export const CANNON = 0;
export const BALLISTA = 1;

export interface TurretDef {
  name: string;
  layer: number;
  range: number;
  reload: number;
  damage: number;
  splash: number;
  hp: number;
  color: string;
}

export const TURRET_DEFS: TurretDef[] = [
  { name: '지상 포탑', layer: GROUND, range: 240, reload: 1.1, damage: 22, splash: 24, hp: 150, color: '#c0874a' },
  { name: '대공 포탑', layer: BOTH, range: 270, reload: 0.45, damage: 16, splash: 0, hp: 120, color: '#5aa0d0' },
];

// ───────── 장애물 (필드에 설치, 지상 적만 영향) ─────────
export const BARRICADE = 0;
export const THORNS = 1;

export interface ObstacleDef {
  name: string;
  hp: number; // 0이면 부서지지 않음
  radius: number;
  slow: number;
  dps: number;
  max: number;
}

export const OBSTACLE_DEFS: ObstacleDef[] = [
  { name: '바리케이드', hp: 160, radius: 13, slow: 0, dps: 0, max: 24 },
  { name: '가시밭', hp: 0, radius: 24, slow: 0.45, dps: 6, max: 12 },
];

// ───────── 스테이지 ─────────
export interface WaveDef {
  kind: number;
  count: number;
  interval: number; // 생성 간격(초)
  start: number; // 전투 시작 후 첫 등장 시각(초)
}

const HANDMADE: WaveDef[][] = [
  [{ kind: ZOMBIE, count: 30, interval: 1.0, start: 0 }],
  [
    { kind: ZOMBIE, count: 45, interval: 0.8, start: 0 },
    { kind: GOBLIN, count: 30, interval: 0.9, start: 8 },
  ],
  [
    { kind: ZOMBIE, count: 50, interval: 0.7, start: 0 },
    { kind: GOBLIN, count: 40, interval: 0.7, start: 5 },
    { kind: GARGOYLE, count: 12, interval: 2.0, start: 12 },
  ],
  [
    { kind: ZOMBIE, count: 80, interval: 0.5, start: 0 },
    { kind: GOBLIN, count: 80, interval: 0.5, start: 6 },
    { kind: GARGOYLE, count: 30, interval: 1.0, start: 8 },
  ],
  [
    { kind: ZOMBIE, count: 120, interval: 0.3, start: 0 },
    { kind: GOBLIN, count: 120, interval: 0.3, start: 4 },
    { kind: GARGOYLE, count: 40, interval: 0.8, start: 8 },
    { kind: DRAGON, count: 1, interval: 1, start: 30 },
  ],
];

/** 5스테이지 이후는 무한 모드: 숫자가 계속 불어나 수천 마리까지 간다. */
export function getStage(n: number): WaveDef[] {
  if (n <= HANDMADE.length) return HANDMADE[n - 1];
  const f = 1 + (n - HANDMADE.length) * 0.6;
  return [
    { kind: ZOMBIE, count: Math.round(120 * f), interval: 0.3 / f, start: 0 },
    { kind: GOBLIN, count: Math.round(120 * f), interval: 0.3 / f, start: 4 },
    { kind: GARGOYLE, count: Math.round(40 * f), interval: 0.8 / f, start: 8 },
    { kind: DRAGON, count: Math.floor((n - 3) / 2), interval: 20, start: 30 },
  ];
}

export function stageCounts(n: number, out: number[]): void {
  out.fill(0);
  for (const w of getStage(n)) out[w.kind] += w.count;
}
