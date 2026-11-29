// 게임 오브젝트 데이터 클래스. 로직은 World가 담당하고 여기는 필드만 둔다.
// (수천 개를 다루므로 종류별 상속 대신 kind 번호 + defs 데이터로 구분)
import type { Poolable } from './pool';

export const P_ARROW = 0;
export const P_FIREBALL = 1;
export const P_MISSILE = 2;
export const P_CANNON = 3;
export const P_BOLT = 4;

export class Enemy implements Poolable {
  active = false;
  gen = 0; // 재사용될 때마다 바뀌는 번호 (유도탄이 "같은 적"인지 확인용)
  kind = 0;
  layer = 1;
  x = 0;
  y = 0;
  hp = 0;
  maxHp = 0;
  speed = 0;
  radius = 0;
  dps = 0;
  phase = 0;
  slowMul = 1;
  lastHit = -1;
  retarget = 0;
  flash = 0; // 피격 반짝임 남은 시간
  targetTurret: Turret | null = null;
}

/** 떠오르는 데미지 숫자 */
export class FloatText implements Poolable {
  active = false;
  x = 0;
  y = 0;
  value = 0;
  life = 0;
  maxLife = 1;
}

export class Projectile implements Poolable {
  active = false;
  type = 0;
  x = 0;
  y = 0;
  sx = 0;
  sy = 0;
  tx = 0;
  ty = 0;
  t = 0;
  dur = 0;
  arc = 0;
  vx = 0;
  vy = 0;
  speed = 0;
  damage = 0;
  radius = 0;
  life = 0;
  target: Enemy | null = null;
  targetGen = -1;
}

export class Particle implements Poolable {
  active = false;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  life = 0;
  maxLife = 1;
  size = 2;
  color = '#fff';
}

export class Gem implements Poolable {
  active = false;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  t = 0;
  value = 1;
}

/** 정신력이 낮을 때 보이는 가짜 적. 충돌 판정 없음. */
export class Phantom implements Poolable {
  active = false;
  kind = 0;
  x = 0;
  y = 0;
  speed = 0;
  life = 0;
}

export class Zone implements Poolable {
  active = false;
  x = 0;
  y = 0;
  radius = 0;
  dps = 0;
  slow = 0;
  life = 0;
  maxLife = 1;
}

/** 번개 줄기, 폭발 고리 같은 짧은 시각 효과 */
export class Flash implements Poolable {
  active = false;
  ring = false;
  x1 = 0;
  y1 = 0;
  x2 = 0;
  y2 = 0;
  radius = 0;
  life = 0;
  maxLife = 1;
  color = '#fff';
}

export class Turret {
  kind = 0;
  slot = 0;
  x = 0;
  y = 0;
  hp = 0;
  maxHp = 0;
  cd = 0;
  aim = -Math.PI / 2;
  alive = true;
}

export class Obstacle {
  kind = 0;
  x = 0;
  dy = 0; // 성벽으로부터의 거리 (기기마다 화면 높이가 달라서 이 값으로 저장)
  y = 0;
  hp = 0;
  maxHp = 0;
  radius = 0;
  alive = true;
}
