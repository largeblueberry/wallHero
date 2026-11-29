// 준비 단계: 적 도착까지 7일. 시간은 "행동을 할 때만" 흐른다 (D25).
//
// 두 종류의 예산이 있다 (D28):
// - 주인공의 7일: 강화, 휴식, 숙면, 병사 훈련. 다 쓰면 전투 시작.
// - 공병의 노동력(인일): 공병 수 × 7일 × 레벨 효율. 수리, 장애물·포탑 설치, 전리품 회수.
//   주인공의 시간과 별개로 병렬로 일한다. 남은 노동력은 다음 달로 이월되지 않는다.
import { PREP_DAYS } from './config';
import type { Hero } from './hero';

export type PrepId =
  | 'repair' | 'barricade' | 'thorns' | 'cannon' | 'ballista' | 'loot'
  | 'upgrade' | 'rest' | 'sleep' | 'train'
  | 'engineer' | 'scout' | 'residents' | 'soldiers'
  | 'potato' | 'wheat' | 'corn' | 'rice' | 'meal' | 'storage'
  | 'start';

/** 준비 화면의 탭. 단계가 진행되면 연구·영웅 탭이 추가된다 (D34). */
export type PrepTab = 'defense' | 'people' | 'farm' | 'hero';

export const PREP_TABS: { id: PrepTab; icon: string; name: string }[] = [
  { id: 'defense', icon: '🛡️', name: '방어' },
  { id: 'people', icon: '👥', name: '인원' },
  { id: 'farm', icon: '🌾', name: '농장' },
  { id: 'hero', icon: '🧙', name: '주인공' },
];

export interface PrepAction {
  id: PrepId;
  /** null이면 탭과 상관없이 항상 보이는 버튼 (전투 시작) */
  tab: PrepTab | null;
  icon: string;
  name: string;
  /** 주인공의 시간 */
  days: number;
  gold: number;
  stamina: number;
  /** 공병 노동력 (인일) */
  labor: number;
  sub: string;
}

export const PREP_ACTIONS: PrepAction[] = [
  // 방어: 공병이 한다
  { id: 'repair', tab: 'defense', icon: '🧱', name: '수리', days: 0, gold: 0, stamina: 0, labor: 6, sub: '🔨6' },
  { id: 'barricade', tab: 'defense', icon: '🪵', name: '바리케이드', days: 0, gold: 15, stamina: 0, labor: 2, sub: '🔨2 · 15G' },
  { id: 'thorns', tab: 'defense', icon: '🌵', name: '가시밭', days: 0, gold: 12, stamina: 0, labor: 1.5, sub: '🔨1.5 · 12G' },
  { id: 'cannon', tab: 'defense', icon: '💣', name: '지상 포탑', days: 0, gold: 50, stamina: 0, labor: 5, sub: '🔨5 · 50G' },
  { id: 'ballista', tab: 'defense', icon: '🎯', name: '대공 포탑', days: 0, gold: 50, stamina: 0, labor: 5, sub: '🔨5 · 50G' },
  { id: 'loot', tab: 'defense', icon: '💰', name: '전리품 회수', days: 0, gold: 0, stamina: 0, labor: 4, sub: '🔨4' },
  // 인원: 누르면 상세·배치 창
  { id: 'engineer', tab: 'people', icon: '🔨', name: '공병', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
  { id: 'scout', tab: 'people', icon: '🔭', name: '정찰병', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
  { id: 'residents', tab: 'people', icon: '🏠', name: '주민', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
  { id: 'soldiers', tab: 'people', icon: '🪖', name: '병사', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
  // 농장: 누르면 상세·배치 창 (농부는 7일 동안 자동으로 일한다)
  { id: 'potato', tab: 'farm', icon: '🥔', name: '감자', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
  { id: 'wheat', tab: 'farm', icon: '🌾', name: '밀', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
  { id: 'corn', tab: 'farm', icon: '🌽', name: '옥수수', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
  { id: 'rice', tab: 'farm', icon: '🍚', name: '쌀', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
  { id: 'meal', tab: 'farm', icon: '🍲', name: '식사', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
  { id: 'storage', tab: 'farm', icon: '📦', name: '창고', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
  // 주인공: 주인공의 7일을 쓴다
  { id: 'upgrade', tab: 'hero', icon: '⭐', name: '스킬 강화', days: 0.5, gold: 0, stamina: 0, labor: 0, sub: '반나절 · ★0' },
  { id: 'rest', tab: 'hero', icon: '☕', name: '휴식', days: 0.5, gold: 0, stamina: 0, labor: 0, sub: '반나절 · 💪+35 🧠+12' },
  { id: 'sleep', tab: 'hero', icon: '🛌', name: '숙면', days: 1, gold: 0, stamina: 0, labor: 0, sub: '1일 · 💪+70 🧠+40' },
  { id: 'train', tab: 'hero', icon: '🪖', name: '병사 훈련', days: 1, gold: 0, stamina: 15, labor: 0, sub: '1일 · 💪15' },
  { id: 'start', tab: null, icon: '⚔️', name: '전투', days: 0, gold: 0, stamina: 0, labor: 0, sub: '' },
];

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
  /** 설치 대기 중인 장애물 종류 (null이면 설치 모드 아님) */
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

  label(): string {
    const hours = Math.max(0, Math.round(this.daysLeft * 24));
    const d = Math.floor(hours / 24);
    const h = hours % 24;
    return h ? `적 도착까지 ${d}일 ${h}시간` : `적 도착까지 ${d}일`;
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
