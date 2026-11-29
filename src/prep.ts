// 준비 단계: 적 도착까지 7일. 시간은 "행동을 할 때만" 흐른다 (D25).
//
// 두 종류의 예산이 있다 (D28):
// - 주인공의 7일: 강화, 휴식, 숙면, 병사 훈련. 다 쓰면 전투 시작.
// - 공병의 노동력(인일): 공병 수 × 7일 × 레벨 효율. 수리, 장애물·포탑 설치, 전리품 회수.
//   주인공의 시간과 별개로 병렬로 일한다. 남은 노동력은 다음 달로 이월되지 않는다.
//
// 화면은 ui/fortress.ts(요새 화면)가 그린다. 여기는 비용과 규칙만.
import { PREP_DAYS } from './config';
import type { Hero } from './hero';

/** 비용이 드는 준비 행동 */
export type PrepId =
  | 'repair' | 'barricade' | 'thorns' | 'cannon' | 'ballista' | 'loot'
  | 'library' | 'upgrade' | 'rest' | 'sleep' | 'train';

/** 요새 화면의 탭 (D34: 단계 4에서 영웅 탭 추가 예정) */
export type PrepTab = 'defense' | 'people' | 'farm' | 'science' | 'hero';

export const PREP_TABS: { id: PrepTab; icon: string; name: string }[] = [
  { id: 'defense', icon: '🛡️', name: '방어' },
  { id: 'people', icon: '👥', name: '인원' },
  { id: 'farm', icon: '🌾', name: '농장' },
  { id: 'science', icon: '🔬', name: '과학' },
  { id: 'hero', icon: '🧙', name: '주인공' },
];

export interface PrepAction {
  id: PrepId;
  icon: string;
  name: string;
  /** 주인공의 시간 */
  days: number;
  gold: number;
  stamina: number;
  /** 공병 노동력 (인일) */
  labor: number;
}

export const PREP_ACTIONS: Record<PrepId, PrepAction> = {
  // 공병이 한다
  repair: { id: 'repair', icon: '🧱', name: '수리', days: 0, gold: 0, stamina: 0, labor: 6 },
  barricade: { id: 'barricade', icon: '🪵', name: '바리케이드', days: 0, gold: 15, stamina: 0, labor: 2 },
  thorns: { id: 'thorns', icon: '🌵', name: '가시밭', days: 0, gold: 12, stamina: 0, labor: 1.5 },
  cannon: { id: 'cannon', icon: '💣', name: '지상 포탑', days: 0, gold: 50, stamina: 0, labor: 5 },
  ballista: { id: 'ballista', icon: '🎯', name: '대공 포탑', days: 0, gold: 50, stamina: 0, labor: 5 },
  loot: { id: 'loot', icon: '💰', name: '전리품 회수', days: 0, gold: 0, stamina: 0, labor: 4 },
  // 서고: 실제 비용은 레벨마다 다르다 (science.ts SCIENCE.libraryCost, Game.costOf)
  library: { id: 'library', icon: '📜', name: '서고', days: 0, gold: 60, stamina: 0, labor: 8 },
  // 주인공의 7일을 쓴다
  upgrade: { id: 'upgrade', icon: '⭐', name: '스킬 강화', days: 0.5, gold: 0, stamina: 0, labor: 0 },
  rest: { id: 'rest', icon: '☕', name: '휴식', days: 0.5, gold: 0, stamina: 0, labor: 0 },
  sleep: { id: 'sleep', icon: '🛌', name: '숙면', days: 1, gold: 0, stamina: 0, labor: 0 },
  train: { id: 'train', icon: '🪖', name: '병사 훈련', days: 1, gold: 0, stamina: 15, labor: 0 },
};

/** 비용을 짧은 글로: "🔨5 · 50G", "반나절 · 💪15" */
export function costText(a: PrepAction): string {
  const parts: string[] = [];
  if (a.days) parts.push(a.days === 0.5 ? '반나절' : `${a.days}일`);
  if (a.labor) parts.push(`🔨${a.labor}`);
  if (a.gold) parts.push(`${a.gold}G`);
  if (a.stamina) parts.push(`💪${a.stamina}`);
  return parts.join(' · ');
}

/** 준비 단계에서 하루가 지날 때 회복되는 마나 */
const MANA_PER_DAY = 40;

export interface PrepState {
  daysLeft: number;
  labor: number;
  laborMax: number;
  lootDone: boolean;
}

export class PrepPhase {
  daysLeft = PREP_DAYS;
  labor = 0;
  laborMax = 0;
  lootDone = false;
  /** 전장에서 설치 중인 장애물 종류 (null이면 요새 화면) */
  placing: number | null = null;

  start(labor: number): void {
    this.daysLeft = PREP_DAYS;
    this.labor = this.laborMax = labor;
    this.lootDone = false;
    this.placing = null;
  }

  get timeUp(): boolean {
    return this.daysLeft <= 0;
  }

  spend(days: number, hero: Hero): void {
    this.daysLeft = Math.max(0, this.daysLeft - days);
    hero.mana = Math.min(hero.maxMana, hero.mana + days * MANA_PER_DAY);
  }

  spendLabor(x: number): void {
    this.labor = Math.max(0, Math.round((this.labor - x) * 10) / 10);
  }

  /** 준비 도중 공병 인원을 바꾸면 이번 달 노동력도 그만큼 늘거나 준다 */
  adjustLabor(delta: number): void {
    this.laborMax = Math.max(0, Math.round((this.laborMax + delta) * 10) / 10);
    this.labor = Math.max(0, Math.round((this.labor + delta) * 10) / 10);
  }

  /** "5일 12시간" */
  timeLeftText(): string {
    const hours = Math.max(0, Math.round(this.daysLeft * 24));
    const d = Math.floor(hours / 24);
    const h = hours % 24;
    return h ? `${d}일 ${h}시간` : `${d}일`;
  }

  label(): string {
    return `적 도착까지 ${this.timeLeftText()}`;
  }

  toData(): PrepState {
    return { daysLeft: this.daysLeft, labor: this.labor, laborMax: this.laborMax, lootDone: this.lootDone };
  }

  fromData(d: PrepState): void {
    this.daysLeft = d.daysLeft;
    this.labor = d.labor;
    this.laborMax = d.laborMax;
    this.lootDone = d.lootDone;
    this.placing = null;
  }
}
