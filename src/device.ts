// 기기 기능: 진동, 화면 꺼짐 방지.
// 지원하지 않는 기기(iPhone은 진동 API 없음)에서는 조용히 아무것도 하지 않는다.
import { settings } from './settings';

/** 지하철처럼 소리를 못 켜는 곳에서 손맛을 주는 진동 패턴 (ms, [진동, 쉼, 진동…]) */
export const HAPTIC = {
  // 웹 진동은 세기 조절이 없어서, 길이와 반복으로 '세게' 느끼게 한다 (사용자 피드백으로 약 2배)
  light: 30,
  levelUp: 80,
  wallHit: 110,
  barricadeLost: 50,
  turretLost: [120, 60, 120],
  bossSpawn: [200, 80, 200, 80, 400],
  bossKill: [150, 60, 350],
  win: [80, 80, 80, 80, 250],
  lose: 700,
} satisfies Record<string, number | number[]>;

export function vibrate(pattern: number | number[]): void {
  if (!settings.vibration || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // 일부 브라우저는 사용자 터치 전 진동을 막는다
  }
}

let lock: WakeLockSentinel | null = null;
let wanted = false;

/** 준비·전투 중에만 화면이 꺼지지 않게 한다 */
export function setKeepAwake(on: boolean): void {
  wanted = on && settings.keepAwake;
  if (wanted) void acquire();
  else release();
}

async function acquire(): Promise<void> {
  if (lock || !('wakeLock' in navigator) || document.hidden) return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!wanted) {
      void l.release();
      return;
    }
    lock = l;
    l.addEventListener('release', () => {
      if (lock === l) lock = null;
    });
  } catch {
    lock = null;
  }
}

function release(): void {
  if (lock) void lock.release().catch(() => {});
  lock = null;
}

// 앱이 백그라운드에 다녀오면 잠금이 풀리므로 다시 요청
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && wanted) void acquire();
});
