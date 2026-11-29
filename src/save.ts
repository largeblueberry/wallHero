// 진행 상황 저장 (폰 브라우저의 localStorage, 오프라인에서도 동작)
//
// 저장은 두 종류:
// - 체크포인트(SAVE_KEY): 스테이지 시작 시점. 패배하면 여기서 다시 도전.
// - 세션(SESSION_KEY): 준비·전투 도중의 현재 상태. 앱을 닫았다 켜면 여기서 이어서.
//   몇 초마다, 그리고 앱이 백그라운드로 갈 때 저장된다.
import type { HeroData } from './hero';
import type { BattleSnapshot } from './world';

const SAVE_KEY = 'wallhero-save-v1';
const SESSION_KEY = 'wallhero-session-v1';

export interface SaveData {
  stage: number;
  hero: HeroData;
  wall: { hp: number; maxHp: number };
  turrets: { kind: number; slot: number; hp: number }[];
  obstacles: { kind: number; x: number; dy: number; hp: number }[];
}

export interface SessionData extends SaveData {
  phase: 'prep' | 'battle';
  daysLeft: number;
  battle: BattleSnapshot | null;
  savedAt: number;
}

function write(key: string, d: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(d));
  } catch {
    // 저장 공간 부족/사생활 보호 모드 등: 저장 없이 계속 진행
  }
}

function read<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

export const writeSave = (d: SaveData): void => write(SAVE_KEY, d);
export const readSave = (): SaveData | null => read<SaveData>(SAVE_KEY);
export const writeSession = (d: SessionData): void => write(SESSION_KEY, d);
export const readSession = (): SessionData | null => read<SessionData>(SESSION_KEY);

export function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // 무시
  }
}
