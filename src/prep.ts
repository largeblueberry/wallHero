// 준비 단계: 7일이 자동으로 흐르고, 행동을 할 때마다 그만큼 시간이 추가로 소모된다.
import { PREP_DAYS, SECONDS_PER_DAY } from './config';
import type { Hero } from './hero';

export type PrepId = 'repair' | 'barricade' | 'thorns' | 'cannon' | 'ballista' | 'upgrade' | 'rest' | 'sleep' | 'start';

export interface PrepAction {
  id: PrepId;
  icon: string;
  name: string;
  days: number;
  gold: number;
  stamina: number;
  sub: string;
}

export const PREP_ACTIONS: PrepAction[] = [
  { id: 'repair', icon: '🧱', name: '수리', days: 1, gold: 0, stamina: 20, sub: '1일 · 💪20' },
  { id: 'barricade', icon: '🪵', name: '바리케이드', days: 0.5, gold: 15, stamina: 8, sub: '반나절 · 15G · 💪8' },
  { id: 'thorns', icon: '🌵', name: '가시밭', days: 0.5, gold: 12, stamina: 6, sub: '반나절 · 12G · 💪6' },
  { id: 'cannon', icon: '💣', name: '지상 포탑', days: 1, gold: 50, stamina: 15, sub: '1일 · 50G · 💪15' },
  { id: 'ballista', icon: '🎯', name: '대공 포탑', days: 1, gold: 50, stamina: 15, sub: '1일 · 50G · 💪15' },
  { id: 'upgrade', icon: '⭐', name: '스킬 강화', days: 0.5, gold: 0, stamina: 0, sub: '반나절 · ★0' },
  { id: 'rest', icon: '☕', name: '휴식', days: 0.5, gold: 0, stamina: 0, sub: '반나절 · 💪+35 🧠+12' },
  { id: 'sleep', icon: '🛌', name: '숙면', days: 1, gold: 0, stamina: 0, sub: '1일 · 💪+70 🧠+40' },
  { id: 'start', icon: '⚔️', name: '전투 시작', days: 0, gold: 0, stamina: 0, sub: '바로 맞서기' },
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

  /** 시간이 다 되면 true */
  update(dt: number, hero: Hero): boolean {
    this.pass(dt / SECONDS_PER_DAY, hero);
    return this.daysLeft <= 0;
  }

  spend(days: number, hero: Hero): void {
    this.pass(days, hero);
  }

  private pass(days: number, hero: Hero): void {
    this.daysLeft = Math.max(0, this.daysLeft - days);
    hero.mana = Math.min(hero.maxMana, hero.mana + days * MANA_PER_DAY);
  }

  label(): string {
    const hours = Math.max(0, this.daysLeft * 24);
    return `적 도착까지 ${Math.floor(hours / 24)}일 ${Math.floor(hours % 24)}시간`;
  }
}
