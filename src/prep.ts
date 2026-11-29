// 준비 단계: 적 도착까지 7일. 시간은 "행동을 할 때만" 흐른다 (D25).
// 7일은 순수한 행동 예산이고, 다 쓰거나 "전투 시작"을 누르면 전투가 시작된다.
import { PREP_DAYS } from './config';
import type { Hero } from './hero';

export type PrepId = 'repair' | 'barricade' | 'thorns' | 'cannon' | 'ballista' | 'upgrade' | 'rest' | 'sleep' | 'start';

/** 준비 화면의 탭. 단계가 진행되면 인원·농장·연구·영웅 탭이 추가된다 (D34). */
export type PrepTab = 'defense' | 'hero';

export const PREP_TABS: { id: PrepTab; icon: string; name: string }[] = [
  { id: 'defense', icon: '🛡️', name: '방어' },
  { id: 'hero', icon: '🧙', name: '주인공' },
];

export interface PrepAction {
  id: PrepId;
  /** null이면 탭과 상관없이 항상 보이는 버튼 (전투 시작) */
  tab: PrepTab | null;
  icon: string;
  name: string;
  days: number;
  gold: number;
  stamina: number;
  sub: string;
}

export const PREP_ACTIONS: PrepAction[] = [
  { id: 'repair', tab: 'defense', icon: '🧱', name: '수리', days: 1, gold: 0, stamina: 20, sub: '1일 · 💪20' },
  { id: 'barricade', tab: 'defense', icon: '🪵', name: '바리케이드', days: 0.5, gold: 15, stamina: 8, sub: '반나절 · 15G · 💪8' },
  { id: 'thorns', tab: 'defense', icon: '🌵', name: '가시밭', days: 0.5, gold: 12, stamina: 6, sub: '반나절 · 12G · 💪6' },
  { id: 'cannon', tab: 'defense', icon: '💣', name: '지상 포탑', days: 1, gold: 50, stamina: 15, sub: '1일 · 50G · 💪15' },
  { id: 'ballista', tab: 'defense', icon: '🎯', name: '대공 포탑', days: 1, gold: 50, stamina: 15, sub: '1일 · 50G · 💪15' },
  { id: 'upgrade', tab: 'hero', icon: '⭐', name: '스킬 강화', days: 0.5, gold: 0, stamina: 0, sub: '반나절 · ★0' },
  { id: 'rest', tab: 'hero', icon: '☕', name: '휴식', days: 0.5, gold: 0, stamina: 0, sub: '반나절 · 💪+35 🧠+12' },
  { id: 'sleep', tab: 'hero', icon: '🛌', name: '숙면', days: 1, gold: 0, stamina: 0, sub: '1일 · 💪+70 🧠+40' },
  { id: 'start', tab: null, icon: '⚔️', name: '전투 시작', days: 0, gold: 0, stamina: 0, sub: '' },
];

/** 준비 단계에서 하루가 지날 때 회복되는 마나 */
const MANA_PER_DAY = 40;

export class PrepPhase {
  daysLeft = PREP_DAYS;
  /** 설치 대기 중인 장애물 종류 (null이면 설치 모드 아님) */
  placing: number | null = null;

  start(): void {
    this.daysLeft = PREP_DAYS;
    this.placing = null;
  }

  get timeUp(): boolean {
    return this.daysLeft <= 0;
  }

  spend(days: number, hero: Hero): void {
    this.daysLeft = Math.max(0, this.daysLeft - days);
    hero.mana = Math.min(hero.maxMana, hero.mana + days * MANA_PER_DAY);
  }

  label(): string {
    const hours = Math.max(0, Math.round(this.daysLeft * 24));
    const d = Math.floor(hours / 24);
    const h = hours % 24;
    return h ? `적 도착까지 ${d}일 ${h}시간` : `적 도착까지 ${d}일`;
  }
}
