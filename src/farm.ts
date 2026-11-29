// 농사와 식사 (단계 2, decisions D27 · D38).
// 실제 북방(한반도 북부·만주) 농사 달력을 단순화했다. 1스테이지 = 1달, 스테이지 1 = 3월.
// DOM을 모르는 순수 로직이라 Node 시뮬레이션에서도 쓸 수 있다.
//
// 한 달의 흐름:
//   준비 단계: 작물별 농부 수, 식사 수준을 정한다 (지난 달 설정 유지)
//   전투 시작: 심을 수 있는 달이면 배정된 농부가 파종
//   달 마무리(승리 후): 자라기 → 수확 → 질병 → 식사(썩기 쉬운 것부터) → 썩음 → 서리
//
// 질병은 단계 2에서는 "발생"만 한다. 대응은 작물을 나눠 심는 것뿐.
// 예방·진단·치료는 단계 3에서 과학자가 담당한다.

export type CropId = 'potato' | 'wheat' | 'corn' | 'rice';
export const CROP_IDS: CropId[] = ['potato', 'wheat', 'corn', 'rice'];
/** 먹는 순서: 빨리 썩는 것부터 */
export const EAT_ORDER: CropId[] = ['potato', 'corn', 'wheat', 'rice'];

export interface CropDef {
  name: string;
  icon: string;
  /** 심을 수 있는 달 (실제 달, 1~12) */
  plant: number[];
  /** 심은 달부터 몇 달째 말에 수확하는지 */
  grow: number;
  /** 농부 1명이 한 번 수확할 때 거두는 양 (1 = 한 명이 한 달 먹는 양) */
  yield: number;
  /** 창고에서 매달 썩는 비율 */
  spoil: number;
  disease: string;
  risk: string;
  fact: string;
}

export const CROPS: Record<CropId, CropDef> = {
  potato: {
    name: '감자', icon: '🥔', plant: [3, 4], grow: 3, yield: 40, spoil: 0.1,
    disease: '감자 역병', risk: '자라는 동안 매달 일정 확률로 밭 전체가 썩음',
    fact: '추위에 강하고 가장 빨리 먹을 수 있다. 1840년대 아일랜드 대기근의 원인.',
  },
  wheat: {
    name: '밀', icon: '🌾', plant: [3, 4], grow: 4, yield: 36, spoil: 0.01,
    disease: '맥각병', risk: '밀을 많이 먹는 달에 곰팡이 중독 → 환각(주인공 정신력 하락)',
    fact: '북방은 겨울밀 대신 봄밀. 수확은 적지만 가장 오래 저장된다.',
  },
  corn: {
    name: '옥수수', icon: '🌽', plant: [4, 5], grow: 4, yield: 48, spoil: 0.03,
    disease: '펠라그라', risk: '식단의 절반 넘게 옥수수인 달이 이어지면 영양실조',
    fact: '서리가 끝난 뒤 심는다. 많이 나지만 옥수수만 먹으면 나이아신 결핍이 온다.',
  },
  rice: {
    name: '쌀', icon: '🍚', plant: [5], grow: 5, yield: 54, spoil: 0.01,
    disease: '말라리아', risk: '여름(6~8월) 논에서 모기가 농부를 감염시킴. 논이 클수록 위험',
    fact: '가장 오래 걸리지만 가장 많이 난다. 여름 내내 논에 물을 댄다.',
  },
};

export type MealId = 'lean' | 'normal' | 'feast';
export const MEAL_IDS: MealId[] = ['lean', 'normal', 'feast'];
export const MEALS: Record<MealId, { name: string; icon: string; mul: number; morale: number; stamina: number; rep: number }> = {
  lean: { name: '절약', icon: '🥣', mul: 0.7, morale: -3, stamina: 0, rep: -1 },
  normal: { name: '보통', icon: '🍲', mul: 1.0, morale: 1, stamina: 15, rep: 1 },
  feast: { name: '풍족', icon: '🍖', mul: 1.3, morale: 4, stamina: 30, rep: 3 },
};

/** 밸런스 수치 (초안). 바꾸면 docs/gameArchitecture.md도 같이 고친다. */
export const FARM = {
  startStock: { potato: 50, wheat: 90, corn: 0, rice: 0 } as Record<CropId, number>,
  /** 자동 식단: 한 작물이 한 끼의 이 비율을 넘지 않게 (다른 식량이 없을 때만 넘김) */
  maxShare: 0.5,
  startFarmers: { potato: 2, wheat: 2, corn: 0, rice: 0 } as Record<CropId, number>,
  /** 11월 말 첫서리: 밭에 남은 작물 전멸 */
  frostMonth: 11,
  /** 농부 레벨당 수확 +8% */
  yieldPerLevel: 0.08,
  shortage: { morale: -8, stamina: -20, rep: -6, leave: 1 },
  /** 그달 먹은 것의 10% 이상인 작물이 3종 이상이면 */
  diversity: { minKinds: 3, minShare: 0.1, morale: 2, rep: 1 },
  blightChance: 0.1,
  ergot: { minShare: 0.2, chance: 0.08, humidMul: 1.5, sanity: -25, morale: -4, wheatLoss: 0.3 },
  pellagra: { share: 0.5, months: 2, morale: -6, deaths: 1, rep: -2 },
  /** 논 농부 1명당 매달 말라리아 위험 */
  malariaPerFarmer: 0.04,
  malariaMonths: [6, 7, 8],
  malaria: { deaths: 1, morale: -4 },
};

export { monthOf } from './calendar';

export interface Field {
  planted: number; // 심은 농부 수 (수확량 기준)
  age: number; // 지난 달 수
}

export interface FarmData {
  assign: Record<CropId, number>;
  fields: Record<CropId, Field | null>;
  stock: Record<CropId, number>;
  meal: MealId;
  level: number;
  xp: number;
  pellagraMonths: number;
}

export function defaultFarmData(): FarmData {
  return {
    assign: { ...FARM.startFarmers },
    fields: { potato: null, wheat: null, corn: null, rice: null },
    stock: { ...FARM.startStock },
    meal: 'normal',
    level: 1,
    xp: 0,
    pellagraMonths: 0,
  };
}

export interface FarmEvent {
  icon: string;
  text: string;
}

/** 달 마무리 결과. game.ts가 사기·평판·스태미나·인원에 반영한다. */
export interface FarmReport {
  harvest: Partial<Record<CropId, number>>;
  frostLost: CropId[];
  need: number;
  eaten: Record<CropId, number>;
  shortage: boolean;
  diverse: boolean;
  morale: number;
  stamina: number;
  sanity: number;
  rep: number;
  /** 말라리아로 잃은 농부 (이미 농부 수에서 뺐다. 표시용) */
  farmerDeaths: number;
  /** 펠라그라로 잃은 사람 (호출한 쪽이 주민에서 빼야 한다) */
  sickDeaths: number;
  /** 굶주려 떠난 사람 (호출한 쪽이 주민에서 빼야 한다) */
  leavers: number;
  events: FarmEvent[];
  levelUps: number;
}

const r1 = (v: number): number => Math.round(v * 10) / 10;

export class Farm {
  assign: Record<CropId, number> = { ...FARM.startFarmers };
  fields: Record<CropId, Field | null> = { potato: null, wheat: null, corn: null, rice: null };
  stock: Record<CropId, number> = { ...FARM.startStock };
  meal: MealId = 'normal';
  level = 1;
  xp = 0;
  pellagraMonths = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.fromData(defaultFarmData());
  }

  get farmers(): number {
    return CROP_IDS.reduce((s, c) => s + this.assign[c], 0);
  }

  get totalStock(): number {
    return CROP_IDS.reduce((s, c) => s + this.stock[c], 0);
  }

  get yieldMul(): number {
    return 1 + FARM.yieldPerLevel * (this.level - 1);
  }

  xpToNext(): number {
    return 10 + 8 * this.level;
  }

  canPlant(crop: CropId, month: number): boolean {
    return CROPS[crop].plant.includes(month) && this.fields[crop] === null;
  }

  /** 예상 수확량 (지금 심은 인원 기준) */
  expectedYield(crop: CropId, planted = this.assign[crop]): number {
    return Math.round(planted * CROPS[crop].yield * this.yieldMul);
  }

  /** 매달 먹는 양 */
  need(eaters: number): number {
    return r1(eaters * MEALS[this.meal].mul);
  }

  /** 지금 창고로 몇 달 버티는지 (썩음은 무시한 대략치) */
  monthsOfFood(eaters: number): number {
    const n = this.need(eaters);
    return n > 0 ? this.totalStock / n : 99;
  }

  /** 전투 시작 때: 이번 달이 파종기인 작물을 심는다. 심은 작물 목록 반환 */
  plant(month: number): CropId[] {
    const planted: CropId[] = [];
    for (const c of CROP_IDS) {
      if (this.assign[c] > 0 && this.canPlant(c, month)) {
        this.fields[c] = { planted: this.assign[c], age: 0 };
        planted.push(c);
      }
    }
    return planted;
  }

  /** 다음 레벨까지. 수확할 때 심은 인원만큼 경험 */
  private addXp(xp: number): number {
    this.xp += xp;
    let ups = 0;
    while (this.level < 10 && this.xp >= this.xpToNext()) {
      this.xp -= this.xpToNext();
      this.level++;
      ups++;
    }
    return ups;
  }

  private loseFarmer(crop: CropId, n: number): number {
    const k = Math.min(n, this.assign[crop]);
    this.assign[crop] -= k;
    const f = this.fields[crop];
    if (f) f.planted = Math.max(0, f.planted - k);
    return k;
  }

  endMonth(month: number, eaters: number, rng: () => number = Math.random): FarmReport {
    const rep: FarmReport = {
      harvest: {}, frostLost: [], need: 0, eaten: { potato: 0, wheat: 0, corn: 0, rice: 0 },
      shortage: false, diverse: false, morale: 0, stamina: 0, sanity: 0, rep: 0, farmerDeaths: 0, sickDeaths: 0, leavers: 0, events: [], levelUps: 0,
    };

    // 1) 자라기·질병(밭)·수확
    for (const c of CROP_IDS) {
      const f = this.fields[c];
      if (!f) continue;
      f.age++;
      if (c === 'potato' && rng() < FARM.blightChance) {
        this.fields[c] = null;
        rep.events.push({ icon: '🥔', text: `감자 역병! 밭의 감자가 모두 썩었어요.` });
        continue;
      }
      if (c === 'rice' && FARM.malariaMonths.includes(month) && f.planted > 0) {
        const p = 1 - Math.pow(1 - FARM.malariaPerFarmer, this.assign.rice);
        if (rng() < p) {
          const lost = this.loseFarmer('rice', FARM.malaria.deaths);
          rep.farmerDeaths += lost;
          rep.morale += FARM.malaria.morale;
          rep.events.push({ icon: '🦟', text: `논에서 말라리아가 돌아 쌀 농부 ${lost}명이 목숨을 잃었어요.` });
        }
      }
      if (f.age >= CROPS[c].grow) {
        const amount = this.expectedYield(c, f.planted);
        this.stock[c] += amount;
        rep.harvest[c] = amount;
        rep.levelUps += this.addXp(f.planted);
        this.fields[c] = null;
      }
    }

    // 2) 식사: 썩기 쉬운 것부터, 단 한 작물이 절반을 넘지 않게 (부족하면 두 번째 차례에서 채움)
    const need = this.need(eaters);
    rep.need = need;
    let left = need;
    for (const pass of [FARM.maxShare, 1]) {
      for (const c of EAT_ORDER) {
        const cap = Math.max(0, need * pass - rep.eaten[c]);
        const take = r1(Math.min(left, this.stock[c], cap));
        if (take <= 0) continue;
        this.stock[c] = r1(this.stock[c] - take);
        rep.eaten[c] = r1(rep.eaten[c] + take);
        left = r1(left - take);
      }
    }
    const ate = need - left;
    const meal = MEALS[this.meal];
    if (left > need * 0.1) {
      rep.shortage = true;
      rep.morale += FARM.shortage.morale;
      rep.stamina += FARM.shortage.stamina;
      rep.rep += FARM.shortage.rep;
      rep.leavers += FARM.shortage.leave;
      rep.events.push({ icon: '🍽️', text: `식량이 부족해 굶주렸어요. (필요 ${need}, 먹은 양 ${r1(ate)})` });
    } else {
      rep.morale += meal.morale;
      rep.stamina += meal.stamina;
      rep.rep += meal.rep;
    }
    const kinds = CROP_IDS.filter((c) => ate > 0 && rep.eaten[c] / ate >= FARM.diversity.minShare).length;
    if (kinds >= FARM.diversity.minKinds) {
      rep.diverse = true;
      rep.morale += FARM.diversity.morale;
      rep.rep += FARM.diversity.rep;
    }

    // 3) 식단 질병
    const share = (c: CropId): number => (ate > 0 ? rep.eaten[c] / ate : 0);
    const er = FARM.ergot;
    if (share('wheat') >= er.minShare) {
      const humid = month >= 6 && month <= 9 ? er.humidMul : 1;
      if (rng() < er.chance * humid) {
        rep.sanity += er.sanity;
        rep.morale += er.morale;
        this.stock.wheat = r1(this.stock.wheat * (1 - er.wheatLoss));
        rep.events.push({ icon: '🌾', text: '맥각병! 곰팡이 핀 밀을 먹고 환각에 시달렸어요. (정신력 하락, 밀 일부 폐기)' });
      }
    }
    const pl = FARM.pellagra;
    if (share('corn') > pl.share) this.pellagraMonths++;
    else this.pellagraMonths = 0;
    if (this.pellagraMonths >= pl.months) {
      rep.sickDeaths += pl.deaths;
      rep.morale += pl.morale;
      rep.rep += pl.rep;
      rep.events.push({ icon: '🌽', text: `펠라그라! 옥수수만 먹은 지 ${this.pellagraMonths}달째, 영양실조로 ${pl.deaths}명이 쓰러졌어요.` });
    }

    // 4) 창고에서 썩음
    for (const c of CROP_IDS) this.stock[c] = r1(this.stock[c] * (1 - CROPS[c].spoil));

    // 5) 서리
    if (month === FARM.frostMonth) {
      for (const c of CROP_IDS) {
        if (this.fields[c]) {
          this.fields[c] = null;
          rep.frostLost.push(c);
        }
      }
      if (rep.frostLost.length) {
        rep.events.push({ icon: '❄️', text: `첫서리! 다 자라지 못한 ${rep.frostLost.map((c) => CROPS[c].name).join(', ')}이(가) 얼어 죽었어요.` });
      }
    }
    return rep;
  }

  toData(): FarmData {
    return {
      assign: { ...this.assign },
      fields: {
        potato: this.fields.potato && { ...this.fields.potato },
        wheat: this.fields.wheat && { ...this.fields.wheat },
        corn: this.fields.corn && { ...this.fields.corn },
        rice: this.fields.rice && { ...this.fields.rice },
      },
      stock: { ...this.stock },
      meal: this.meal,
      level: this.level,
      xp: this.xp,
      pellagraMonths: this.pellagraMonths,
    };
  }

  fromData(d: FarmData): void {
    this.assign = { ...d.assign };
    this.fields = {
      potato: d.fields.potato && { ...d.fields.potato },
      wheat: d.fields.wheat && { ...d.fields.wheat },
      corn: d.fields.corn && { ...d.fields.corn },
      rice: d.fields.rice && { ...d.fields.rice },
    };
    this.stock = { ...d.stock };
    this.meal = d.meal;
    this.level = d.level;
    this.xp = d.xp;
    this.pellagraMonths = d.pellagraMonths;
  }
}
