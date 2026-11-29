// 주인공(마나/스태미나/정신력, 스킬, 성장)과 성벽.
import { MAX_SKILL_LEVEL, SKILL_DEFS, STARTING_SKILLS } from './defs';
import type { SkillDef } from './defs';

export interface SkillState {
  unlocked: boolean;
  level: number;
  cd: number;
}

export interface HeroData {
  maxMana: number;
  mana: number;
  manaRegen: number;
  maxStamina: number;
  stamina: number;
  maxSanity: number;
  sanity: number;
  sanityResist: number;
  gold: number;
  xp: number;
  level: number;
  upgradePoints: number;
  turretDmgMul: number;
  skills: { unlocked: boolean; level: number }[];
}

export class Hero {
  maxMana = 100;
  mana = 100;
  manaRegen = 6;
  maxStamina = 100;
  stamina = 100;
  maxSanity = 100;
  sanity = 100;
  sanityResist = 1;
  gold = 120;
  xp = 0;
  level = 1;
  upgradePoints = 0;
  turretDmgMul = 1;
  skills: SkillState[] = [];

  constructor() {
    this.reset();
  }

  reset(): void {
    this.fromData({
      maxMana: 100, mana: 100, manaRegen: 6,
      maxStamina: 100, stamina: 100,
      maxSanity: 100, sanity: 100, sanityResist: 1,
      gold: 120, xp: 0, level: 1, upgradePoints: 0, turretDmgMul: 1,
      skills: SKILL_DEFS.map((_, i) => ({ unlocked: STARTING_SKILLS.includes(i), level: 1 })),
    });
  }

  xpToNext(): number {
    return 8 + this.level * 6;
  }

  /** 경험치 획득. 레벨이 올랐으면 true (강화 포인트 +1) */
  addXp(v: number): boolean {
    this.xp += v;
    let up = false;
    while (this.xp >= this.xpToNext()) {
      this.xp -= this.xpToNext();
      this.level++;
      this.upgradePoints++;
      up = true;
    }
    return up;
  }

  /** 헛것 강도 0~1. 정신력 50 미만부터 시작 */
  get hallucination(): number {
    return this.sanity >= 50 ? 0 : (50 - this.sanity) / 50;
  }

  get damageMul(): number {
    return this.sanity < 25 ? 0.75 : 1;
  }

  get tired(): boolean {
    return this.stamina < 20;
  }

  restore(stamina: number, sanity: number): void {
    this.stamina = Math.min(this.maxStamina, this.stamina + stamina);
    this.sanity = Math.min(this.maxSanity, this.sanity + sanity);
  }

  toData(): HeroData {
    return {
      maxMana: this.maxMana, mana: this.mana, manaRegen: this.manaRegen,
      maxStamina: this.maxStamina, stamina: this.stamina,
      maxSanity: this.maxSanity, sanity: this.sanity, sanityResist: this.sanityResist,
      gold: this.gold, xp: this.xp, level: this.level, upgradePoints: this.upgradePoints,
      turretDmgMul: this.turretDmgMul,
      skills: this.skills.map((s) => ({ unlocked: s.unlocked, level: s.level })),
    };
  }

  fromData(d: HeroData): void {
    this.maxMana = d.maxMana;
    this.mana = d.mana;
    this.manaRegen = d.manaRegen;
    this.maxStamina = d.maxStamina;
    this.stamina = d.stamina;
    this.maxSanity = d.maxSanity;
    this.sanity = d.sanity;
    this.sanityResist = d.sanityResist;
    this.gold = d.gold;
    this.xp = d.xp;
    this.level = d.level;
    this.upgradePoints = d.upgradePoints;
    this.turretDmgMul = d.turretDmgMul;
    this.skills = SKILL_DEFS.map((_, i) => ({
      unlocked: d.skills[i]?.unlocked ?? false,
      level: d.skills[i]?.level ?? 1,
      cd: 0,
    }));
  }
}

export class Wall {
  maxHp = 1000;
  hp = 1000;

  reset(): void {
    this.maxHp = 1000;
    this.hp = 1000;
  }
}

// ───────── 강화 선택지 (3개 중 1개 고르기) ─────────
export interface Upgrade {
  icon: string;
  title: string;
  desc: string;
  apply: () => void;
}

function upgradeDesc(d: SkillDef): string {
  let s = '피해 +30%, 쿨타임 감소';
  if (d.shape === 'circle' || d.shape === 'zone') s += ', 범위 +10%';
  if (d.shape === 'cone') s += ', 사거리 +8%';
  if (d.shape === 'homing') s += ', 2레벨마다 미사일 +1';
  return s;
}

export function rollUpgrades(hero: Hero, wall: Wall): Upgrade[] {
  const opts: Upgrade[] = [];
  SKILL_DEFS.forEach((d, i) => {
    const s = hero.skills[i];
    if (!s.unlocked) {
      opts.push({ icon: d.icon, title: `${d.name} 습득`, desc: d.desc, apply: () => { s.unlocked = true; s.level = 1; } });
    } else if (s.level < MAX_SKILL_LEVEL) {
      opts.push({ icon: d.icon, title: `${d.name} Lv${s.level + 1}`, desc: upgradeDesc(d), apply: () => { s.level++; } });
    }
  });
  opts.push(
    { icon: '🔷', title: '마나 증폭', desc: '최대 마나 +20, 마나 회복 +15%', apply: () => { hero.maxMana += 20; hero.mana += 20; hero.manaRegen *= 1.15; } },
    { icon: '💪', title: '체력 단련', desc: '최대 스태미나 +25', apply: () => { hero.maxStamina += 25; hero.stamina += 25; } },
    { icon: '🧠', title: '강인한 정신', desc: '정신력 소모 -20%', apply: () => { hero.sanityResist *= 0.8; } },
    { icon: '🛠️', title: '포탑 개량', desc: '포탑 피해 +25%', apply: () => { hero.turretDmgMul *= 1.25; } },
    { icon: '🏰', title: '성벽 보강', desc: '성벽 최대 내구도 +200 (즉시 +200)', apply: () => { wall.maxHp += 200; wall.hp += 200; } },
  );
  for (let i = opts.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [opts[i], opts[j]] = [opts[j], opts[i]];
  }
  return opts.slice(0, 3);
}
