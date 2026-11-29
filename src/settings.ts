// 사용자 설정. 진행 저장과 별도로 보관해서 "새 게임"을 해도 유지된다.
const KEY = 'wallhero-settings-v1';

export interface Settings {
  /** 스와이프 1px당 조준경 이동량 */
  sensitivity: number;
  vibration: boolean;
  /** 30fps로 제한해서 배터리·발열을 줄임 */
  batterySaver: boolean;
  /** 준비·전투 중 화면 꺼짐 방지 */
  keepAwake: boolean;
  /** 조준경에 스킬 범위 표시 */
  rangePreview: boolean;
}

export const SENSITIVITIES = [0.8, 1.2, 1.5, 2.0, 2.6];

export const settings: Settings = {
  sensitivity: 1.5,
  vibration: true,
  batterySaver: false,
  keepAwake: true,
  rangePreview: true,
};

export function loadSettings(): void {
  try {
    const s = localStorage.getItem(KEY);
    if (s) Object.assign(settings, JSON.parse(s));
  } catch {
    // 기본값 사용
  }
}

export function saveSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // 무시
  }
}
