// 진행 상황 저장 (폰 브라우저의 localStorage, 오프라인에서도 동작)
import type { HeroData } from './hero';

const KEY = 'wallhero-save-v1';

export interface SaveData {
  stage: number;
  hero: HeroData;
  wall: { hp: number; maxHp: number };
  turrets: { kind: number; slot: number; hp: number }[];
  obstacles: { kind: number; x: number; dy: number; hp: number }[];
}

export function writeSave(d: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    // 저장 공간 부족/사생활 보호 모드 등: 저장 없이 계속 진행
  }
}

export function readSave(): SaveData | null {
  try {
    const s = localStorage.getItem(KEY);
    return s ? (JSON.parse(s) as SaveData) : null;
  } catch {
    return null;
  }
}
