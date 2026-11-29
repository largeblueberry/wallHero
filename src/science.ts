// 과학: 📜 서고, 과학자, 매달 쌓이는 과학, 몬스터 표본 (decisions D41, D42, D45)
// 단계 3a-1은 뼈대만: 서고를 짓고 과학자를 두면 매달 과학이 쌓인다.
// 연구동 4종과 연구 목록(과학을 쓰는 곳)은 3a-2에서 들어온다.
// DOM을 모르는 순수 로직이라 Node 시뮬레이션에서도 쓸 수 있다.
import { seasonOfMonth } from './calendar';

/** 밸런스 수치 (초안). 바꾸면 docs/gameArchitecture.md도 같이 고친다. */
export const SCIENCE = {
  maxLibraryLevel: 3,
  /** 서고 짓기(Lv1)·레벨업 비용. [레벨 0→1, 1→2, 2→3] */
  libraryCost: [
    { gold: 60, labor: 8 },
    { gold: 120, labor: 12 },
    { gold: 200, labor: 16 },
  ],
  /** 서고 레벨별 과학자 자리 */
  seats: [0, 2, 4, 6],
  /** 과학자 1명이 한 달에 만드는 과학 */
  perScientist: 3,
  /** 서고 레벨이 1 오를 때마다 과학 생산 +25% */
  perLevel: 0.25,
  /** 매달 유지비 = 레벨 × 이 값. 겨울(12~2월)엔 난방비로 2배 (기둥 3: 북방) */
  upkeepPerLevel: 4,
  winterUpkeepMul: 2,
  /** 몬스터 표본 1개의 과학 가치 (적 종류 순서: 좀비, 고블린, 가고일, 드래곤) */
  specimenValue: [3, 3, 5, 15],
};

export interface ScienceData {
  library: number;
  scientists: number;
  points: number;
  /** 아직 연구하지 않은 표본의 과학 가치 합 */
  specimens: number;
  specimenCount: number;
}

export function defaultScienceData(): ScienceData {
  return { library: 0, scientists: 0, points: 0, specimens: 0, specimenCount: 0 };
}

export interface ScienceReport {
  upkeep: number;
  /** 유지비를 못 내서 이번 달 연구가 멈췄는지 */
  unpaid: boolean;
  gained: number;
  fromSpecimens: number;
  specimensUsed: number;
}

export class Science {
  library = 0;
  scientists = 0;
  points = 0;
  specimens = 0;
  specimenCount = 0;

  reset(): void {
    this.fromData(defaultScienceData());
  }

  get seats(): number {
    return SCIENCE.seats[this.library];
  }

  /** 다음 서고 레벨 비용 (최고 레벨이면 null) */
  get nextCost(): { gold: number; labor: number } | null {
    return this.library < SCIENCE.maxLibraryLevel ? SCIENCE.libraryCost[this.library] : null;
  }

  build(): void {
    if (this.library < SCIENCE.maxLibraryLevel) this.library++;
  }

  canAssign(delta: number, idle: number): boolean {
    if (delta > 0) return idle >= delta && this.scientists + delta <= this.seats;
    return this.scientists >= -delta;
  }

  /** 이번 달 과학 생산 (표본 제외) */
  get perMonth(): number {
    if (!this.library) return 0;
    return Math.round(this.scientists * SCIENCE.perScientist * (1 + SCIENCE.perLevel * (this.library - 1)));
  }

  upkeep(month: number): number {
    const base = this.library * SCIENCE.upkeepPerLevel;
    return seasonOfMonth(month) === 3 ?base * SCIENCE.winterUpkeepMul : base;
  }

  /** 전리품 회수 때 표본을 얻는다. 기습한 몬스터는 표본이 하나 더 (살아 있던 놈이라 귀하다) */
  addSpecimen(kind: number, ambush: boolean): number {
    const n = ambush ? 2 : 1;
    this.specimens += n * (SCIENCE.specimenValue[kind] ?? 3);
    this.specimenCount += n;
    return n;
  }

  /** 과학자를 잃을 때 (사람이 떠나거나 죽을 때 마지막 순서). 실제로 뺀 수 */
  remove(n: number): number {
    const k = Math.min(n, this.scientists);
    this.scientists -= k;
    return k;
  }

  /** 한 달 마무리: 유지비를 내면 과학이 쌓이고, 과학자가 있으면 표본도 연구한다 */
  endMonth(month: number, gold: number): ScienceReport {
    const rep: ScienceReport = { upkeep: 0, unpaid: false, gained: 0, fromSpecimens: 0, specimensUsed: 0 };
    if (!this.library) return rep;
    rep.upkeep = this.upkeep(month);
    if (gold < rep.upkeep) {
      rep.unpaid = true;
      rep.upkeep = 0;
      return rep;
    }
    rep.gained = this.perMonth;
    if (this.scientists > 0 && this.specimens > 0) {
      rep.fromSpecimens = this.specimens;
      rep.specimensUsed = this.specimenCount;
      this.specimens = 0;
      this.specimenCount = 0;
    }
    this.points += rep.gained + rep.fromSpecimens;
    return rep;
  }

  toData(): ScienceData {
    return { library: this.library, scientists: this.scientists, points: this.points, specimens: this.specimens, specimenCount: this.specimenCount };
  }

  fromData(d: ScienceData): void {
    this.library = d.library;
    this.scientists = d.scientists;
    this.points = d.points;
    this.specimens = d.specimens;
    this.specimenCount = d.specimenCount;
  }
}
