// 진행 상황 저장 (폰 브라우저의 localStorage, 오프라인에서도 동작)
//
// 저장은 두 종류:
// - 체크포인트(SAVE_KEY): 스테이지 시작 시점. 패배하면 여기서 다시 도전.
// - 세션(SESSION_KEY): 준비·전투 도중의 현재 상태. 앱을 닫았다 켜면 여기서 이어서.
//   몇 초마다, 그리고 앱이 백그라운드로 갈 때 저장된다.
//
// 버전 관리: 저장 구조가 바뀌면 SAVE_VERSION을 올리고 MIGRATIONS에 변환 함수를 하나 추가한다.
// 읽을 때 오래된 저장은 한 버전씩 차례로 변환된다 (v1 → v2 → v3 …).
import { defaultColonyData } from './colony';
import type { ColonyData } from './colony';
import { defaultFarmData } from './farm';
import type { FarmData } from './farm';
import { defaultScienceData } from './science';
import type { ScienceData } from './science';
import type { HeroData } from './hero';
import type { PrepState } from './prep';
import type { BattleSnapshot } from './world';

export const SAVE_VERSION = 5;

const SAVE_KEY = 'wallhero-save';
const SESSION_KEY = 'wallhero-session';
/** v1 시절 키 이름. 읽을 때만 사용하고, 새 키로 옮긴 뒤 지운다. */
const LEGACY_KEYS: Record<string, string> = {
  [SAVE_KEY]: 'wallhero-save-v1',
  [SESSION_KEY]: 'wallhero-session-v1',
};

export interface SaveData {
  version: number;
  stage: number;
  hero: HeroData;
  wall: { hp: number; maxHp: number };
  turrets: { kind: number; slot: number; hp: number }[];
  obstacles: { kind: number; x: number; dy: number; hp: number }[];
  colony: ColonyData;
  farm: FarmData;
  science: ScienceData;
}

export interface SessionData extends SaveData {
  phase: 'prep' | 'battle';
  prep: PrepState;
  battle: BattleSnapshot | null;
  savedAt: number;
}

type Raw = Record<string, unknown>;

/** MIGRATIONS[n]: 버전 n 저장을 n+1로 바꾼다 */
const MIGRATIONS: Record<number, (d: Raw) => Raw> = {
  // v1 → v2: 버전 필드 도입 (구조는 동일)
  1: (d) => ({ ...d, version: 2 }),
  // v2 → v3: 인원(colony) 추가, 세션의 daysLeft → prep 상태(공병 노동력 포함)
  2: (d) => {
    const colony = defaultColonyData();
    const out: Raw = { ...d, version: 3, colony };
    if ('phase' in d) {
      const labor = colony.roles.engineer.count * 7;
      out.prep = { daysLeft: typeof d.daysLeft === 'number' ? d.daysLeft : 7, labor, laborMax: labor, lootDone: true };
      delete out.daysLeft;
    }
    return out;
  },
  // v3 → v4: 농사(farm)·평판 추가. 대기 주민 중 최대 4명을 감자·밀 농부로 배치하고 시작 식량을 준다.
  3: (d) => {
    const colony = { ...(d.colony as ColonyData) };
    const farm = defaultFarmData();
    const farmers = Math.min(4, colony.idle);
    farm.assign = { potato: Math.ceil(farmers / 2), wheat: Math.floor(farmers / 2), corn: 0, rice: 0 };
    colony.idle -= farmers;
    colony.reputation = 50;
    return { ...d, version: 4, colony, farm };
  },
  // v4 → v5: 과학(서고·과학자·표본) 추가. 처음엔 서고가 없다.
  4: (d) => ({ ...d, version: 5, science: defaultScienceData() }),
};

function migrate<T>(raw: unknown): T | null {
  if (!raw || typeof raw !== 'object') return null;
  let d = raw as Raw;
  let v = typeof d.version === 'number' ? d.version : 1;
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) return null;
    d = step(d);
    v++;
  }
  // 더 새로운 버전(다른 기기에서 업데이트된 앱 등)은 읽지 않는다
  return v === SAVE_VERSION ? (d as T) : null;
}

function write(key: string, d: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(d));
    localStorage.removeItem(LEGACY_KEYS[key]);
  } catch {
    // 저장 공간 부족/사생활 보호 모드 등: 저장 없이 계속 진행
  }
}

function read<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(key) ?? localStorage.getItem(LEGACY_KEYS[key]);
    return s ? migrate<T>(JSON.parse(s)) : null;
  } catch {
    return null;
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
    localStorage.removeItem(LEGACY_KEYS[key]);
  } catch {
    // 무시
  }
}

type Unversioned<T> = Omit<T, 'version'>;

export const writeSave = (d: Unversioned<SaveData>): void => write(SAVE_KEY, { ...d, version: SAVE_VERSION });
export const readSave = (): SaveData | null => read<SaveData>(SAVE_KEY);
export const writeSession = (d: Unversioned<SessionData>): void => write(SESSION_KEY, { ...d, version: SAVE_VERSION });
export const readSession = (): SessionData | null => read<SessionData>(SESSION_KEY);
export const clearSession = (): void => remove(SESSION_KEY);
