// 요새의 사람들: 주민, 역할(공병·정찰병), 숨은 병사(사기·숙련도). (decisions D28, D29, D35)
// DOM을 모르는 순수 로직이라 Node 시뮬레이션에서도 쓸 수 있다.
//
// 인원 단위: 일반 인원은 "숫자 + 역할 레벨"로만 관리한다 (개인 X). 영웅만 개인 (단계 4).
import { PREP_DAYS } from './config';
import { getStage } from './defs';

export type RoleId = 'engineer' | 'scout';
export const ROLE_IDS: RoleId[] = ['engineer', 'scout'];

export const ROLE_DEFS: Record<RoleId, { name: string; icon: string; work: string }> = {
  engineer: { name: '공병', icon: '🔨', work: '수리, 장애물·포탑 설치, 전리품 회수' },
  scout: { name: '정찰병', icon: '🔭', work: '다음 달 적 정보 수집 (스테이지 클리어 직후 출발)' },
};

/** 밸런스 수치 (초안). 바꾸면 docs/gameArchitecture.md도 같이 고친다. */
export const COLONY = {
  /** 시작 인원: 주민 2 + 공병 4 + 정찰병 2 (+ 농부 4는 farm.ts) = 12명 */
  start: { idle: 2, engineer: 4, scout: 2, morale: 60, reputation: 50 },
  maxRoleLevel: 10,
  /** 공병 레벨당 노동 효율 +15% */
  laborPerLevel: 0.15,
  /** 평판 → 매달 합류 인원. 위에서부터 처음 만족하는 줄 (음수 = 이탈) */
  arrivals: [
    { rep: 80, n: 3 },
    { rep: 60, n: 2 },
    { rep: 40, n: 1 },
    { rep: 20, n: 0 },
    { rep: -1, n: -1 },
  ],
  /** 평판 기준선: 북방이라 가만히 있으면 매달 이만큼 떨어진다 */
  repBaseline: -2,
  /** 겨울이 끝나면(3월) 난민 도착 (죽음의 소용돌이 안전장치, D35) */
  refugees: 4,
  /** 숨은 병사도 밥을 먹는다: 기본 + 포탑 1개당 */
  soldierEaters: { base: 2, perTurret: 1 },
  /** 일 없는 주민 1명이 한 달에 버는 골드 */
  idleIncome: 3,
  /** 위험 확률은 레벨마다 기본값의 12%씩 줄어든다 (Lv9 ≈ 4%만 남음) */
  riskDropPerLevel: 0.12,
  scoutDeath: 0.25,
  scoutDeathMin: 0.03,
  lootRisk: 0.35,
  lootRiskMin: 0.01,
  /** 전리품 = 지난 전투 획득 골드 × 이 비율 */
  lootShare: 0.5,
  /** 기습으로 다친 공병 때문에 줄어드는 노동력 */
  injuryLabor: 4,
  /** 북방의 혹독함: 매달 사기가 이만큼 떨어진다 */
  moraleDrift: -3,
  moraleWin: 3,
  moraleCleanWin: 2, // 성벽 80% 이상 지키면 추가
  moraleTurretLost: -5,
  moraleDeath: -3,
  moraleTrain: 1,
  profXpPerLevel: 60,
  profXpBattle: 10,
  profXpTrain: 15,
  maxProfLevel: 10,
};

export interface RoleData {
  count: number;
  level: number;
  xp: number;
}

/** 정찰 결과. 종류별로 "어떤 적인지", "몇 마리인지"를 따로 안다. */
export interface IntelData {
  stage: number;
  kindKnown: boolean[];
  countKnown: boolean[];
  sent: number;
  lost: number;
}

export interface ColonyData {
  idle: number;
  roles: Record<RoleId, RoleData>;
  soldiers: { morale: number; profXp: number };
  reputation: number;
  loot: { gold: number; kinds: number[] };
  intel: IntelData | null;
}

export function defaultColonyData(): ColonyData {
  const s = COLONY.start;
  return {
    idle: s.idle,
    roles: {
      engineer: { count: s.engineer, level: 1, xp: 0 },
      scout: { count: s.scout, level: 1, xp: 0 },
    },
    soldiers: { morale: s.morale, profXp: 0 },
    reputation: s.reputation,
    loot: { gold: 0, kinds: [] },
    intel: null,
  };
}

export interface MonthReport {
  moraleDelta: number;
  repDelta: number;
  income: number;
  /** 평판에 따른 합류(+) 또는 이탈(-) */
  arrivals: number;
  refugees: number;
  lootGold: number;
}

export interface LootResult {
  gold: number;
  ambush: boolean;
  death: boolean;
  kind: number;
  levelUps: number;
}

const r1 = (v: number): number => Math.round(v * 10) / 10;

export class Colony {
  idle = 0;
  roles: Record<RoleId, RoleData> = defaultColonyData().roles;
  morale = 60;
  profXp = 0;
  reputation = 50;
  lootGold = 0;
  lootKinds: number[] = [];
  intel: IntelData | null = null;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.fromData(defaultColonyData());
  }

  /** 주민 + 공병 + 정찰병 (농부는 farm.ts가 따로 센다) */
  get population(): number {
    return this.idle + this.roles.engineer.count + this.roles.scout.count;
  }

  /** 사람을 잃을 때: 대기 주민 → 정찰병 → 공병 순서로 뺀다. 실제로 뺀 수 반환 */
  removePeople(n: number): number {
    let left = n;
    const take = (avail: number): number => {
      const k = Math.min(avail, left);
      left -= k;
      return k;
    };
    this.idle -= take(this.idle);
    this.roles.scout.count -= take(this.roles.scout.count);
    this.roles.engineer.count -= take(this.roles.engineer.count);
    return n - left;
  }

  arrivalsFor(rep: number): number {
    for (const a of COLONY.arrivals) if (rep >= a.rep) return a.n;
    return -1;
  }

  soldierEaters(turrets: number): number {
    return COLONY.soldierEaters.base + COLONY.soldierEaters.perTurret * turrets;
  }

  // ───────── 역할 ─────────
  xpToNext(level: number): number {
    return 10 + 8 * level;
  }

  /** 역할 경험치. 오른 레벨 수를 반환 (일한 만큼 자동 성장, D35) */
  addXp(role: RoleId, xp: number): number {
    const r = this.roles[role];
    r.xp += xp;
    let ups = 0;
    while (r.level < COLONY.maxRoleLevel && r.xp >= this.xpToNext(r.level)) {
      r.xp -= this.xpToNext(r.level);
      r.level++;
      ups++;
    }
    if (r.level >= COLONY.maxRoleLevel) r.xp = 0;
    return ups;
  }

  canAssign(role: RoleId, delta: number): boolean {
    return delta > 0 ? this.idle >= delta : this.roles[role].count >= -delta;
  }

  assign(role: RoleId, delta: number): void {
    if (!this.canAssign(role, delta)) return;
    this.roles[role].count += delta;
    this.idle -= delta;
  }

  private riskFactor(role: RoleId): number {
    return Math.max(0, 1 - COLONY.riskDropPerLevel * (this.roles[role].level - 1));
  }

  // ───────── 공병 ─────────
  /** 공병 1명이 한 달(7일) 동안 하는 일의 양 (인일) */
  get laborPerEngineer(): number {
    return r1(PREP_DAYS * (1 + COLONY.laborPerLevel * (this.roles.engineer.level - 1)));
  }

  get laborPerMonth(): number {
    return r1(this.roles.engineer.count * this.laborPerEngineer);
  }

  get lootRiskChance(): number {
    return Math.max(COLONY.lootRiskMin, COLONY.lootRisk * this.riskFactor('engineer'));
  }

  /** 전리품 회수. 일정 확률로 완전히 죽지 않은 몬스터의 기습을 받는다. */
  collectLoot(laborUsed: number, rng: () => number = Math.random): LootResult {
    const ambush = rng() < this.lootRiskChance;
    let gold = this.lootGold;
    let death = false;
    if (ambush) {
      gold = Math.round(gold * 0.5);
      death = this.roles.engineer.count > 0 && rng() < 0.5;
      if (death) {
        this.roles.engineer.count--;
        this.addMorale(COLONY.moraleDeath);
      }
    }
    const kinds = this.lootKinds.length ? this.lootKinds : [0];
    const kind = kinds[Math.floor(rng() * kinds.length)];
    this.lootGold = 0;
    const levelUps = this.addXp('engineer', laborUsed);
    return { gold, ambush, death, kind, levelUps };
  }

  // ───────── 정찰병 ─────────
  get scoutDeathChance(): number {
    return Math.max(COLONY.scoutDeathMin, COLONY.scoutDeath * this.riskFactor('scout'));
  }

  /** 같은 정보를 몇 명이 나눠 드는지. 인원이 많을수록 정보가 잘 살아남는다. */
  get scoutRedundancy(): number {
    const n = this.roles.scout.count;
    return Math.min(n, 1 + Math.floor(n / 2));
  }

  /**
   * 다음 스테이지 정찰. 정보 조각 = 적 종류마다 [정체, 숫자].
   * 각 조각을 정찰병 몇 명에게 나눠 맡기고, 맡은 사람이 모두 죽으면 그 조각은 ???.
   * safe: 첫 스테이지처럼 반드시 성공시킬 때.
   */
  scout(stage: number, safe = false, rng: () => number = Math.random): IntelData {
    const kinds = new Set(getStage(stage).filter((w) => w.count > 0).map((w) => w.kind));
    const n = this.roles.scout.count;
    const intel: IntelData = { stage, kindKnown: [false, false, false, false], countKnown: [false, false, false, false], sent: n, lost: 0 };
    if (n === 0) return intel;
    const deathP = safe ? 0 : this.scoutDeathChance;
    const alive = Array.from({ length: n }, () => rng() >= deathP);
    const red = this.scoutRedundancy;
    const carried = (): boolean => {
      const picks = new Set<number>();
      while (picks.size < red) picks.add(Math.floor(rng() * n));
      for (const p of picks) if (alive[p]) return true;
      return false;
    };
    for (const k of kinds) {
      intel.kindKnown[k] = carried();
      intel.countKnown[k] = carried();
    }
    intel.lost = alive.filter((a) => !a).length;
    const survivors = n - intel.lost;
    this.roles.scout.count = survivors;
    if (intel.lost > 0) this.addMorale(COLONY.moraleDeath * intel.lost);
    this.addXp('scout', 6 * survivors);
    this.intel = intel;
    return intel;
  }

  // ───────── 숨은 병사 ─────────
  get profLevel(): number {
    return Math.min(COLONY.maxProfLevel, 1 + Math.floor(this.profXp / COLONY.profXpPerLevel));
  }

  get moraleMul(): number {
    return 0.7 + 0.5 * (this.morale / 100);
  }

  get profMul(): number {
    return 1 + 0.06 * (this.profLevel - 1);
  }

  /** 포탑 연사 속도 배율 = 사기 × 숙련도 */
  get turretRateMul(): number {
    return this.moraleMul * this.profMul;
  }

  addMorale(d: number): void {
    this.morale = Math.max(0, Math.min(100, this.morale + d));
  }

  train(): void {
    this.profXp += COLONY.profXpTrain;
    this.addMorale(COLONY.moraleTrain);
  }

  // ───────── 한 달 마무리 (스테이지 승리 후) ─────────
  /**
   * 사기·평판·수입·합류를 정리한다 (D33).
   * 평판 변화 = 식사(farm이 계산한 repFromFood) + (사기-50)/10 + 북방 기준선
   * idleWorkers: 일이 없는 사람 수 (대기 주민 + 지금 밭이 없는 농부) → 잡일 수입
   * nextMonth: 다음 달(실제 달). 3월이면 겨울을 버틴 대가로 난민이 온다.
   */
  endMonth(r: {
    goldEarned: number;
    kinds: number[];
    wallRatio: number;
    turretsLost: number;
    moraleFromFood: number;
    repFromFood: number;
    idleWorkers: number;
    nextMonth: number;
  }): MonthReport {
    const before = this.morale;
    this.addMorale(COLONY.moraleWin + (r.wallRatio >= 0.8 ? COLONY.moraleCleanWin : 0));
    this.addMorale(COLONY.moraleTurretLost * r.turretsLost);
    this.addMorale(COLONY.moraleDrift);
    this.addMorale(r.moraleFromFood);
    this.profXp += COLONY.profXpBattle;
    this.lootGold = Math.round(r.goldEarned * COLONY.lootShare);
    this.lootKinds = [...r.kinds];
    const income = r.idleWorkers * COLONY.idleIncome;

    const repBefore = this.reputation;
    const repDelta = r.repFromFood + (this.morale - 50) / 10 + COLONY.repBaseline;
    this.reputation = Math.max(0, Math.min(100, Math.round((this.reputation + repDelta) * 10) / 10));

    let arrivals = this.arrivalsFor(this.reputation);
    if (arrivals > 0) this.idle += arrivals;
    else if (arrivals < 0) arrivals = -this.removePeople(-arrivals);
    const refugees = r.nextMonth === 3 ? COLONY.refugees : 0;
    this.idle += refugees;
    return {
      moraleDelta: this.morale - before,
      repDelta: this.reputation - repBefore,
      income,
      arrivals,
      refugees,
      lootGold: this.lootGold,
    };
  }

  // ───────── 저장 ─────────
  toData(): ColonyData {
    return {
      idle: this.idle,
      roles: { engineer: { ...this.roles.engineer }, scout: { ...this.roles.scout } },
      soldiers: { morale: this.morale, profXp: this.profXp },
      reputation: this.reputation,
      loot: { gold: this.lootGold, kinds: [...this.lootKinds] },
      intel: this.intel ? { ...this.intel, kindKnown: [...this.intel.kindKnown], countKnown: [...this.intel.countKnown] } : null,
    };
  }

  fromData(d: ColonyData): void {
    this.idle = d.idle;
    this.roles = { engineer: { ...d.roles.engineer }, scout: { ...d.roles.scout } };
    this.morale = d.soldiers.morale;
    this.profXp = d.soldiers.profXp;
    this.reputation = d.reputation ?? COLONY.start.reputation;
    this.lootGold = d.loot.gold;
    this.lootKinds = [...d.loot.kinds];
    this.intel = d.intel ? { ...d.intel, kindKnown: [...d.intel.kindKnown], countKnown: [...d.intel.countKnown] } : null;
  }
}
