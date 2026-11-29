// 전투 시뮬레이션: 적 생성·이동·공격, 포탑, 투사체, 스킬, 경험치 보석, 헛것.
// DOM에 의존하지 않아서 브라우저 없이도 테스트할 수 있다.
import { AIR, BOTH, GROUND, MAX_ENEMIES, TURRET_SLOTS, WORLD_W, layout, turretSlotX } from './config';
import {
  BARRICADE, CANNON, DRAGON, ENEMY_DEFS, OBSTACLE_DEFS, SKILL_DEFS, THORNS, TURRET_DEFS,
  getStage, skillCooldown, skillCount, skillDamage, skillRadius, skillRange,
} from './defs';
import type { WaveDef } from './defs';
import {
  Enemy, FloatText, Flash, Gem, Obstacle, P_ARROW, P_BOLT, P_CANNON, P_FIREBALL, P_MISSILE,
  Particle, Phantom, Projectile, Turret, Zone,
} from './entities';
import { SpatialGrid } from './grid';
import type { Hero, Wall } from './hero';
import { Pool } from './pool';

const FLAME_COLORS = ['#ffe066', '#ffa94d', '#ff6b3d'];
const SK_FLAME = 2;
const COMBO_WINDOW = 1.5; // 이 시간 안에 다음 처치가 나오면 콤보 유지
const ENEMY_STRIDE = 5; // 스냅샷: kind, x, y, hp, speed
const ZONE_STRIDE = 7; // 스냅샷: x, y, radius, dps, slow, life, maxLife

export type BattleResult = 'win' | 'lose' | null;

/** 화면 밖(진동·토스트)에서 반응할 만한 전투 사건. World는 DOM을 모르므로 이벤트로만 알린다. */
export type WorldEvent = 'levelUp' | 'wallHit' | 'turretLost' | 'barricadeLost' | 'bossSpawn' | 'bossKill';

/** 전투 도중 저장용 스냅샷. 투사체·파티클 같은 순간적인 것은 버리고 핵심 상태만 담는다. */
export interface BattleSnapshot {
  time: number;
  waveSpawned: number[];
  waveAcc: number[];
  remaining: number[];
  kills: number;
  goldEarned: number;
  levelsGained: number;
  bestCombo: number;
  turretsLost?: number;
  flameTime: number;
  flameLevel: number;
  pendingXp: number;
  cds: number[];
  enemies: number[];
  zones: number[];
}

const r1 = (v: number): number => Math.round(v * 10) / 10;

export class World {
  readonly enemies = new Pool<Enemy>(() => new Enemy(), 600, MAX_ENEMIES);
  readonly projectiles = new Pool<Projectile>(() => new Projectile(), 200, 2500);
  readonly particles = new Pool<Particle>(() => new Particle(), 400, 900);
  readonly gems = new Pool<Gem>(() => new Gem(), 300, 4000);
  readonly phantoms = new Pool<Phantom>(() => new Phantom(), 20, 60);
  readonly zones = new Pool<Zone>(() => new Zone(), 4, 24);
  readonly flashes = new Pool<Flash>(() => new Flash(), 16, 80);
  readonly floats = new Pool<FloatText>(() => new FloatText(), 30, 60);
  readonly grid = new SpatialGrid(MAX_ENEMIES);
  turrets: Turret[] = [];
  obstacles: Obstacle[] = [];

  /** 종류별 남은 적 수 (살아있는 수 + 아직 안 나온 수) */
  readonly remaining = [0, 0, 0, 0];
  stageKinds: number[] = [];
  time = 0;
  kills = 0;
  goldEarned = 0;
  levelsGained = 0;
  flameTime = 0;
  flameAngle = -Math.PI / 2;
  aimX = WORLD_W / 2;
  aimY = 300;
  shake = 0;
  boss: Enemy | null = null;
  combo = 0;
  bestCombo = 0;
  /** 포탑 연사 속도 배율. 숨은 병사의 사기 × 숙련도 (D29). game이 전투 시작 때 넣어준다. */
  turretRateMul = 1;
  turretsLost = 0;
  onEvent: (e: WorldEvent) => void = () => {};

  private comboTimer = 0;
  private wallBucket = 10; // 성벽 내구도 10% 단위. 칸이 줄 때마다 wallHit 이벤트

  private waves: WaveDef[] = [];
  private waveSpawned: number[] = [];
  private waveAcc: number[] = [];
  private flameLevel = 1;
  private castId = 0;
  private genCounter = 0;
  private phantomAcc = 0;
  private structuresDirty = false;
  private obstacleMinY = Infinity;

  constructor(
    private readonly hero: Hero,
    private readonly wall: Wall,
  ) {}

  // ───────── 전투 준비/정리 ─────────
  startBattle(stage: number): void {
    this.clearTransient();
    this.waves = getStage(stage);
    this.waveSpawned = this.waves.map(() => 0);
    this.waveAcc = this.waves.map((w) => w.interval);
    this.remaining.fill(0);
    for (const w of this.waves) this.remaining[w.kind] += w.count;
    this.stageKinds = [];
    for (let k = 0; k < this.remaining.length; k++) if (this.remaining[k] > 0) this.stageKinds.push(k);
    this.time = 0;
    this.kills = 0;
    this.goldEarned = 0;
    this.levelsGained = 0;
    this.phantomAcc = 0;
    this.bestCombo = 0;
    this.turretsLost = 0;
    this.wallBucket = this.wallTenths();
    for (const s of this.hero.skills) s.cd = 0;
    this.relayout();
  }

  private wallTenths(): number {
    return Math.ceil((this.wall.hp / this.wall.maxHp) * 10);
  }

  clearTransient(): void {
    this.enemies.clear();
    this.projectiles.clear();
    this.particles.clear();
    this.gems.clear();
    this.phantoms.clear();
    this.zones.clear();
    this.flashes.clear();
    this.floats.clear();
    this.grid.build(this.enemies.items, 0);
    this.flameTime = 0;
    this.boss = null;
    this.shake = 0;
    this.combo = 0;
    this.comboTimer = 0;
  }

  totalRemaining(): number {
    let s = 0;
    for (const r of this.remaining) s += r;
    return s;
  }

  // ───────── 메인 업데이트 ─────────
  update(dt: number): BattleResult {
    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 1.5);
    this.updateSpawns(dt);
    this.updateHero(dt);
    this.updateEnemies(dt);
    const tenths = this.wallTenths();
    if (tenths < this.wallBucket) {
      this.wallBucket = tenths;
      this.onEvent('wallHit');
    }
    // 적 목록 정리 후 그리드를 만든다. 다음 프레임 이동 전까지 인덱스가 그대로 유지된다.
    this.enemies.compact();
    this.grid.build(this.enemies.items, this.enemies.count);
    this.updateTurrets(dt);
    this.updateProjectiles(dt);
    this.updateFlame(dt);
    this.updateZones(dt);
    this.updateGems(dt);
    this.updateParticles(dt);
    this.updatePhantoms(dt);
    this.updateFlashes(dt);
    this.updateFloats(dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }
    this.floats.compact();
    this.projectiles.compact();
    this.particles.compact();
    this.gems.compact();
    this.phantoms.compact();
    this.zones.compact();
    this.flashes.compact();
    if (this.structuresDirty) this.cleanupStructures();

    if (this.wall.hp <= 0) {
      this.wall.hp = 0;
      return 'lose';
    }
    if (this.totalRemaining() <= 0) {
      this.flushGems();
      return 'win';
    }
    return null;
  }

  private updateSpawns(dt: number): void {
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i];
      if (this.time < w.start || this.waveSpawned[i] >= w.count) continue;
      this.waveAcc[i] += dt;
      while (this.waveAcc[i] >= w.interval && this.waveSpawned[i] < w.count) {
        this.waveAcc[i] -= w.interval;
        this.waveSpawned[i]++;
        this.spawnEnemy(w.kind);
      }
    }
  }

  private spawnEnemy(kind: number): void {
    const e = this.enemies.spawn();
    if (!e) {
      this.remaining[kind]--; // 풀이 가득 찬 극단적 상황: 그 적은 없던 것으로
      return;
    }
    const d = ENEMY_DEFS[kind];
    this.initEnemy(e, kind);
    e.speed = d.speed * (0.85 + Math.random() * 0.3);
    e.x = d.radius + Math.random() * (WORLD_W - 2 * d.radius);
    e.y = -d.radius - Math.random() * 30;
    if (kind === DRAGON) {
      e.x = WORLD_W / 2 + (Math.random() - 0.5) * 120;
      this.boss = e;
      this.onEvent('bossSpawn');
    }
  }

  private initEnemy(e: Enemy, kind: number): void {
    const d = ENEMY_DEFS[kind];
    e.kind = kind;
    e.layer = d.layer;
    e.hp = e.maxHp = d.hp;
    e.speed = d.speed;
    e.radius = d.radius;
    e.dps = d.dps;
    e.phase = Math.random() * Math.PI * 2;
    e.slowMul = 1;
    e.lastHit = -1;
    e.retarget = 0;
    e.flash = 0;
    e.targetTurret = null;
    e.gen = ++this.genCounter;
  }

  private updateHero(dt: number): void {
    const h = this.hero;
    h.mana = Math.min(h.maxMana, h.mana + h.manaRegen * dt);
    h.stamina = Math.min(h.maxStamina, h.stamina + 2.5 * dt);
    let drain = 0.35;
    if (this.boss) drain += ENEMY_DEFS[DRAGON].sanityDrain;
    h.sanity = Math.max(0, h.sanity - drain * h.sanityResist * dt);
    for (const s of h.skills) if (s.cd > 0) s.cd -= dt;
  }

  private updateEnemies(dt: number): void {
    const items = this.enemies.items;
    const n = this.enemies.count;
    const wallY = layout.wallY;
    const obs = this.obstacles;
    const thorn = OBSTACLE_DEFS[THORNS];
    for (let i = 0; i < n; i++) {
      const e = items[i];
      if (!e.active) continue;
      if (e.flash > 0) e.flash -= dt;
      if (e.layer === GROUND) {
        // 지상: 성벽으로 직진. 바리케이드에 막히면 부수고, 가시밭에서는 느려진다.
        let slow = e.slowMul;
        e.slowMul = 1;
        let blocked: Obstacle | null = null;
        if (e.y > this.obstacleMinY) {
          for (let k = 0; k < obs.length; k++) {
            const o = obs[k];
            if (!o.alive) continue;
            const dx = e.x - o.x;
            const dy = e.y - o.y;
            const rr = o.radius + e.radius;
            if (dx * dx + dy * dy >= rr * rr) continue;
            if (o.kind === BARRICADE) {
              if (e.y < o.y) {
                blocked = o;
                break;
              }
            } else {
              slow *= 1 - thorn.slow;
              this.damage(e, thorn.dps * dt);
            }
          }
          if (!e.active) continue;
        }
        if (blocked) {
          blocked.hp -= e.dps * dt;
          if (blocked.hp <= 0) {
            blocked.alive = false;
            this.structuresDirty = true;
            this.burst(blocked.x, blocked.y, '#8b6a43', 10, 90);
            this.onEvent('barricadeLost');
          }
        } else if (e.y + e.radius >= wallY) {
          e.y = wallY - e.radius;
          this.wall.hp -= e.dps * dt;
        } else {
          e.y += e.speed * slow * dt;
          e.x += Math.sin(this.time * 1.3 + e.phase) * 10 * dt;
        }
      } else {
        // 공중: 장애물 무시. 포탑 → (없으면) 주인공 순서로 공격.
        e.retarget -= dt;
        let t = e.targetTurret;
        if (e.retarget <= 0 || (t !== null && !t.alive)) {
          t = this.nearestTurret(e.x, e.y);
          e.targetTurret = t;
          e.retarget = 1.5;
        }
        const tx = t ? t.x : layout.heroX;
        const ty = (t ? t.y : layout.heroY) - 4;
        const dx = tx - e.x;
        const dy = ty - e.y;
        const d = Math.hypot(dx, dy);
        if (d > e.radius + 10) {
          const s = (e.speed * dt) / d;
          e.x += dx * s + Math.sin(this.time * 2 + e.phase) * 14 * dt;
          e.y += dy * s;
        } else if (t) {
          t.hp -= e.dps * dt;
          if (t.hp <= 0) {
            t.alive = false;
            this.structuresDirty = true;
            this.burst(t.x, t.y, '#aaaaaa', 14, 110);
            this.shake = Math.max(this.shake, 0.25);
            this.turretsLost++;
            this.onEvent('turretLost');
          }
        } else {
          this.wall.hp -= e.dps * 0.6 * dt;
          this.hero.sanity = Math.max(0, this.hero.sanity - 0.8 * this.hero.sanityResist * dt);
        }
      }
      if (e.x < e.radius) e.x = e.radius;
      else if (e.x > WORLD_W - e.radius) e.x = WORLD_W - e.radius;
    }
  }

  private nearestTurret(x: number, y: number): Turret | null {
    let best: Turret | null = null;
    let bd = Infinity;
    for (const t of this.turrets) {
      if (!t.alive) continue;
      const d = (t.x - x) ** 2 + (t.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  }

  private updateTurrets(dt: number): void {
    for (const t of this.turrets) {
      if (!t.alive) continue;
      t.cd -= dt;
      if (t.cd > 0) continue;
      const d = TURRET_DEFS[t.kind];
      const target =
        t.kind === CANNON
          ? this.grid.frontmost(t.x, t.y, d.range, GROUND)
          : (this.grid.nearest(t.x, t.y, d.range, AIR) ?? this.grid.nearest(t.x, t.y, d.range, GROUND));
      if (!target) {
        t.cd = 0.15;
        continue;
      }
      t.cd = d.reload / this.turretRateMul;
      t.aim = Math.atan2(target.y - t.y, target.x - t.x);
      const dmg = d.damage * this.hero.turretDmgMul;
      if (t.kind === CANNON) {
        const dist = Math.hypot(target.x - t.x, target.y - t.y);
        const dur = 0.35 + dist / 500;
        const ty = Math.min(target.y + target.speed * dur, layout.wallY - 4);
        this.launchLob(P_CANNON, t.x, t.y, target.x, ty, dur, dmg, d.splash, 30);
      } else {
        this.launchHoming(P_BOLT, t.x, t.y, t.aim, 420, target, dmg, 2, target.x, target.y);
      }
    }
  }

  // ───────── 투사체 ─────────
  private launchLob(type: number, sx: number, sy: number, tx: number, ty: number, dur: number, dmg: number, radius: number, arc: number): void {
    const p = this.projectiles.spawn();
    if (!p) return;
    p.type = type;
    p.x = p.sx = sx;
    p.y = p.sy = sy;
    p.tx = tx;
    p.ty = ty;
    p.t = 0;
    p.dur = dur;
    p.arc = arc;
    p.damage = dmg;
    p.radius = radius;
    p.target = null;
  }

  private launchHoming(type: number, x: number, y: number, angle: number, speed: number, target: Enemy | null, dmg: number, life: number, tx: number, ty: number): void {
    const p = this.projectiles.spawn();
    if (!p) return;
    p.type = type;
    p.x = x;
    p.y = y;
    p.vx = Math.cos(angle) * speed;
    p.vy = Math.sin(angle) * speed;
    p.speed = speed;
    p.target = target;
    p.targetGen = target ? target.gen : -1;
    p.damage = dmg;
    p.life = life;
    p.tx = tx;
    p.ty = ty;
  }

  private updateProjectiles(dt: number): void {
    const items = this.projectiles.items;
    for (let i = 0; i < this.projectiles.count; i++) {
      const p = items[i];
      if (!p.active) continue;
      if (p.type === P_ARROW) {
        const dx = p.tx - p.x;
        const dy = p.ty - p.y;
        const d = Math.hypot(dx, dy);
        const step = p.speed * dt;
        if (d <= step) {
          p.active = false;
          const e = this.grid.nearest(p.tx, p.ty, p.radius, BOTH);
          if (e) {
            this.damage(e, p.damage, true);
            this.burst(p.tx, p.ty, '#ffffff', 3, 80);
          }
        } else {
          p.x += (dx / d) * step;
          p.y += (dy / d) * step;
        }
      } else if (p.type === P_FIREBALL || p.type === P_CANNON) {
        p.t += dt;
        const k = Math.min(1, p.t / p.dur);
        p.x = p.sx + (p.tx - p.sx) * k;
        p.y = p.sy + (p.ty - p.sy) * k - Math.sin(Math.PI * k) * p.arc;
        if (k >= 1) {
          p.active = false;
          this.explode(p.tx, p.ty, p.radius, p.damage, GROUND, p.type === P_FIREBALL ? '#ff8a3d' : '#d9a066');
        }
      } else {
        this.updateHoming(p, dt);
      }
    }
  }

  private updateHoming(p: Projectile, dt: number): void {
    let t = p.target;
    if (t && (!t.active || t.gen !== p.targetGen)) {
      t = this.grid.nearest(p.x, p.y, 220, AIR) ?? this.grid.nearest(p.x, p.y, 220, GROUND);
      p.target = t;
      p.targetGen = t ? t.gen : -1;
    }
    const tx = t ? t.x : p.tx;
    const ty = t ? t.y : p.ty;
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = Math.hypot(dx, dy) || 1;
    const turn = Math.min(1, 6 * dt);
    p.vx += ((dx / d) * p.speed - p.vx) * turn;
    p.vy += ((dy / d) * p.speed - p.vy) * turn;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    const color = p.type === P_MISSILE ? '#ff5c8a' : '#cfe8ff';
    if (d < (t ? t.radius + 5 : 10)) {
      p.active = false;
      const hit = t ?? this.grid.nearest(p.x, p.y, 18, BOTH);
      if (hit) this.damage(hit, p.damage, p.type === P_MISSILE);
      this.burst(p.x, p.y, color, 3, 70);
    } else if (p.life <= 0 || p.y < -60 || p.y > layout.wallY + 40 || p.x < -40 || p.x > WORLD_W + 40) {
      p.active = false;
    } else if (p.type === P_MISSILE && this.particles.count < 700) {
      const s = this.particles.spawn();
      if (s) {
        s.x = p.x;
        s.y = p.y;
        s.vx = s.vy = 0;
        s.life = s.maxLife = 0.25;
        s.size = 2;
        s.color = '#ffb3c8';
      }
    }
  }

  private explode(x: number, y: number, r: number, dmg: number, layer: number, color: string): void {
    const n = this.grid.query(x, y, r, layer);
    for (let k = 0; k < n; k++) this.damage(this.grid.at(k), dmg, true);
    const f = this.flashes.spawn();
    if (f) {
      f.ring = true;
      f.x1 = x;
      f.y1 = y;
      f.radius = r;
      f.life = f.maxLife = 0.25;
      f.color = color;
    }
    this.burst(x, y, color, 8, 120);
  }

  // ───────── 스킬 ─────────
  /** 스킬 발사. 실패 사유가 있으면 문자열 반환 (토스트로 표시) */
  fireSkill(i: number, ax: number, ay: number): string | null {
    const h = this.hero;
    const s = h.skills[i];
    const def = SKILL_DEFS[i];
    if (!s.unlocked) return '아직 배우지 않은 스킬이에요 (준비 단계에서 습득)';
    if (s.cd > 0) return null;
    if (h.mana < def.mana) return '마나가 부족해요';
    h.mana -= def.mana;
    h.stamina = Math.max(0, h.stamina - def.stamina);
    s.cd = skillCooldown(def, s.level) * (h.tired ? 1.6 : 1);
    const lvl = s.level;
    const dmg = skillDamage(def, lvl) * h.damageMul;
    const hx = layout.heroX;
    const hy = layout.heroY - 6;
    switch (def.shape) {
      case 'point': {
        const p = this.projectiles.spawn();
        if (p) {
          p.type = P_ARROW;
          p.x = hx;
          p.y = hy;
          p.tx = ax;
          p.ty = ay;
          p.speed = 900;
          p.damage = dmg;
          p.radius = def.radius;
        }
        break;
      }
      case 'circle': {
        const dist = Math.hypot(ax - hx, ay - hy);
        this.launchLob(P_FIREBALL, hx, hy, ax, ay, Math.max(0.2, dist / 420), dmg, skillRadius(def, lvl), 70);
        break;
      }
      case 'cone':
        this.flameTime = def.duration;
        this.flameLevel = lvl;
        break;
      case 'line':
        this.castLightning(hx, hy, ax, ay, dmg, def.radius, def.color);
        break;
      case 'homing':
        this.castMissiles(hx, hy, ax, ay, dmg, skillCount(def, lvl), def.range);
        break;
      case 'zone': {
        const z = this.zones.spawn();
        if (z) {
          z.x = ax;
          z.y = ay;
          z.radius = skillRadius(def, lvl);
          z.dps = dmg;
          z.slow = def.slow;
          z.life = z.maxLife = def.duration;
        }
        break;
      }
    }
    return null;
  }

  private castLightning(hx: number, hy: number, ax: number, ay: number, dmg: number, width: number, color: string): void {
    const id = ++this.castId;
    let dx = ax - hx;
    let dy = ay - hy;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    let endX = hx;
    let endY = hy;
    for (let t = 0; t < 1200; t += 20) {
      const x = hx + dx * t;
      const y = hy + dy * t;
      if (y < -40 || x < -20 || x > WORLD_W + 20 || y > layout.wallY + 10) break;
      endX = x;
      endY = y;
      const n = this.grid.query(x, y, width, BOTH);
      for (let k = 0; k < n; k++) {
        const e = this.grid.at(k);
        if (e.lastHit === id) continue;
        e.lastHit = id;
        this.damage(e, dmg, true);
      }
    }
    const f = this.flashes.spawn();
    if (f) {
      f.ring = false;
      f.x1 = hx;
      f.y1 = hy;
      f.x2 = endX;
      f.y2 = endY;
      f.life = f.maxLife = 0.2;
      f.color = color;
    }
  }

  private castMissiles(hx: number, hy: number, ax: number, ay: number, dmg: number, n: number, seek: number): void {
    let cnt = this.grid.query(ax, ay, seek, AIR);
    if (cnt === 0) cnt = this.grid.query(ax, ay, seek, BOTH);
    for (let k = 0; k < n; k++) {
      const target = cnt > 0 ? this.grid.at(k % cnt) : null;
      const a = -Math.PI / 2 + (k - (n - 1) / 2) * 0.32;
      this.launchHoming(P_MISSILE, hx, hy, a, 380, target, dmg, 3, ax, ay);
    }
  }

  private updateFlame(dt: number): void {
    if (this.flameTime <= 0) return;
    this.flameTime -= dt;
    const def = SKILL_DEFS[SK_FLAME];
    const range = skillRange(def, this.flameLevel);
    const half = def.angle;
    const hx = layout.heroX;
    const hy = layout.heroY - 6;
    const ang = Math.atan2(this.aimY - hy, this.aimX - hx);
    this.flameAngle = ang;
    const dps = skillDamage(def, this.flameLevel) * this.hero.damageMul;
    const n = this.grid.query(hx, hy, range, GROUND);
    for (let k = 0; k < n; k++) {
      const e = this.grid.at(k);
      const ex = e.x - hx;
      const ey = e.y - hy;
      let diff = Math.abs(Math.atan2(ey, ex) - ang);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      const dist = Math.max(1, Math.hypot(ex, ey));
      if (diff <= half + e.radius / dist) this.damage(e, dps * dt);
    }
    for (let k = 0; k < 5; k++) {
      const p = this.particles.spawn();
      if (!p) break;
      const a = ang + (Math.random() - 0.5) * 2 * half;
      const sp = (range / 0.45) * (0.6 + Math.random() * 0.5);
      p.x = hx;
      p.y = hy;
      p.vx = Math.cos(a) * sp;
      p.vy = Math.sin(a) * sp;
      p.life = p.maxLife = 0.45;
      p.size = 3 + Math.random() * 3;
      p.color = FLAME_COLORS[(Math.random() * 3) | 0];
    }
  }

  private updateZones(dt: number): void {
    const items = this.zones.items;
    for (let i = 0; i < this.zones.count; i++) {
      const z = items[i];
      if (!z.active) continue;
      z.life -= dt;
      if (z.life <= 0) {
        z.active = false;
        continue;
      }
      const n = this.grid.query(z.x, z.y, z.radius, GROUND);
      for (let k = 0; k < n; k++) {
        const e = this.grid.at(k);
        this.damage(e, z.dps * dt);
        if (e.active) e.slowMul = Math.min(e.slowMul, 1 - z.slow);
      }
    }
  }

  // ───────── 처치/보상 ─────────
  /** showNumber: 한 방짜리 공격만 숫자를 띄운다 (지속 피해까지 띄우면 화면이 숫자로 덮임) */
  damage(e: Enemy, amount: number, showNumber = false): void {
    if (!e.active) return;
    e.hp -= amount;
    e.flash = 0.08;
    if (showNumber) {
      const f = this.floats.spawn();
      if (f) {
        f.x = e.x + (Math.random() - 0.5) * 6;
        f.y = e.y - e.radius - 2;
        f.value = Math.round(amount);
        f.life = f.maxLife = 0.6;
      }
    }
    if (e.hp <= 0) this.kill(e);
  }

  private updateFloats(dt: number): void {
    const items = this.floats.items;
    for (let i = 0; i < this.floats.count; i++) {
      const f = items[i];
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) f.active = false;
      else f.y -= 28 * dt;
    }
  }

  private kill(e: Enemy): void {
    e.active = false;
    const d = ENEMY_DEFS[e.kind];
    this.remaining[e.kind]--;
    this.kills++;
    this.combo++;
    this.comboTimer = COMBO_WINDOW;
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;
    this.hero.gold += d.gold;
    this.goldEarned += d.gold;
    const g = this.gems.spawn();
    if (g) {
      g.x = e.x;
      g.y = e.y;
      g.vx = (Math.random() - 0.5) * 60;
      g.vy = (Math.random() - 0.5) * 60;
      g.t = 0;
      g.value = d.xp;
    } else {
      this.gainXp(d.xp);
    }
    const big = e.kind === DRAGON;
    this.burst(e.x, e.y, d.color, big ? 40 : 4, big ? 160 : 60);
    if (e === this.boss) {
      this.shake = 0.8;
      this.onEvent('bossKill');
      this.findBoss();
    }
  }

  private findBoss(): void {
    this.boss = null;
    for (let i = 0; i < this.enemies.count; i++) {
      const o = this.enemies.items[i];
      if (o.active && o.kind === DRAGON) this.boss = o;
    }
  }

  private gainXp(v: number): void {
    if (this.hero.addXp(v)) {
      this.levelsGained++;
      this.onEvent('levelUp');
    }
  }

  // ───────── 전투 중 저장/복원 ─────────
  snapshot(): BattleSnapshot {
    const enemies: number[] = [];
    for (let i = 0; i < this.enemies.count; i++) {
      const e = this.enemies.items[i];
      if (e.active) enemies.push(e.kind, r1(e.x), r1(e.y), r1(e.hp), r1(e.speed));
    }
    const zones: number[] = [];
    for (let i = 0; i < this.zones.count; i++) {
      const z = this.zones.items[i];
      if (z.active) zones.push(r1(z.x), r1(z.y), r1(z.radius), r1(z.dps), z.slow, r1(z.life), z.maxLife);
    }
    let pendingXp = 0;
    for (let i = 0; i < this.gems.count; i++) if (this.gems.items[i].active) pendingXp += this.gems.items[i].value;
    return {
      time: this.time,
      waveSpawned: [...this.waveSpawned],
      waveAcc: [...this.waveAcc],
      remaining: [...this.remaining],
      kills: this.kills,
      goldEarned: this.goldEarned,
      levelsGained: this.levelsGained,
      bestCombo: this.bestCombo,
      turretsLost: this.turretsLost,
      flameTime: this.flameTime,
      flameLevel: this.flameLevel,
      pendingXp,
      cds: this.hero.skills.map((s) => r1(Math.max(0, s.cd))),
      enemies,
      zones,
    };
  }

  /** startBattle(stage) 직후에 호출해서 저장된 전투 상태를 되살린다 */
  restoreBattle(s: BattleSnapshot): void {
    this.time = s.time;
    this.waveSpawned = [...s.waveSpawned];
    this.waveAcc = [...s.waveAcc];
    s.remaining.forEach((v, i) => (this.remaining[i] = v));
    this.kills = s.kills;
    this.goldEarned = s.goldEarned;
    this.levelsGained = s.levelsGained;
    this.bestCombo = s.bestCombo;
    this.turretsLost = s.turretsLost ?? 0;
    this.flameTime = s.flameTime;
    this.flameLevel = s.flameLevel;
    s.cds.forEach((cd, i) => {
      if (this.hero.skills[i]) this.hero.skills[i].cd = cd;
    });
    for (let k = 0; k + ENEMY_STRIDE <= s.enemies.length; k += ENEMY_STRIDE) {
      const e = this.enemies.spawn();
      if (!e) break;
      this.initEnemy(e, s.enemies[k]);
      e.x = s.enemies[k + 1];
      e.y = s.enemies[k + 2];
      e.hp = s.enemies[k + 3];
      e.speed = s.enemies[k + 4];
    }
    for (let k = 0; k + ZONE_STRIDE <= s.zones.length; k += ZONE_STRIDE) {
      const z = this.zones.spawn();
      if (!z) break;
      [z.x, z.y, z.radius, z.dps, z.slow, z.life, z.maxLife] = s.zones.slice(k, k + ZONE_STRIDE);
    }
    this.findBoss();
    this.wallBucket = this.wallTenths();
    this.grid.build(this.enemies.items, this.enemies.count);
    if (s.pendingXp > 0) this.gainXp(s.pendingXp);
  }

  private flushGems(): void {
    for (let i = 0; i < this.gems.count; i++) {
      const g = this.gems.items[i];
      if (!g.active) continue;
      this.gainXp(g.value);
      g.active = false;
    }
    this.gems.compact();
  }

  private updateGems(dt: number): void {
    const items = this.gems.items;
    const hx = layout.heroX;
    const hy = layout.heroY;
    for (let i = 0; i < this.gems.count; i++) {
      const g = items[i];
      if (!g.active) continue;
      g.t += dt;
      if (g.t < 0.3) {
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        continue;
      }
      const dx = hx - g.x;
      const dy = hy - g.y;
      const d = Math.hypot(dx, dy);
      const sp = 150 + g.t * 500;
      if (d < 12 || d < sp * dt) {
        g.active = false;
        this.gainXp(g.value);
      } else {
        g.x += (dx / d) * sp * dt;
        g.y += (dy / d) * sp * dt;
      }
    }
  }

  // ───────── 시각 효과 ─────────
  burst(x: number, y: number, color: string, n: number, speed: number): void {
    if (this.particles.count > 700) n = Math.min(n, 1);
    for (let k = 0; k < n; k++) {
      const p = this.particles.spawn();
      if (!p) return;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * s;
      p.vy = Math.sin(a) * s;
      p.life = p.maxLife = 0.25 + Math.random() * 0.35;
      p.size = 2 + Math.random() * 2;
      p.color = color;
    }
  }

  private updateParticles(dt: number): void {
    const items = this.particles.items;
    const damp = Math.max(0, 1 - 3 * dt);
    for (let i = 0; i < this.particles.count; i++) {
      const p = items[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= damp;
      p.vy *= damp;
    }
  }

  private updatePhantoms(dt: number): void {
    const hal = this.hero.hallucination;
    if (hal > 0) {
      this.phantomAcc += dt * hal * 2.5;
      while (this.phantomAcc >= 1) {
        this.phantomAcc -= 1;
        this.spawnPhantom();
      }
    }
    const items = this.phantoms.items;
    for (let i = 0; i < this.phantoms.count; i++) {
      const p = items[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.burst(p.x, p.y, 'rgba(200,180,255,0.6)', 3, 30);
        continue;
      }
      p.y += p.speed * dt;
    }
  }

  private spawnPhantom(): void {
    const kinds = this.stageKinds.filter((k) => k !== DRAGON);
    if (kinds.length === 0) return;
    const p = this.phantoms.spawn();
    if (!p) return;
    const kind = kinds[(Math.random() * kinds.length) | 0];
    const d = ENEMY_DEFS[kind];
    p.kind = kind;
    p.x = d.radius + Math.random() * (WORLD_W - 2 * d.radius);
    p.y = layout.fieldTop + Math.random() * (layout.wallY - layout.fieldTop) * 0.6;
    p.speed = d.speed;
    p.life = 1.5 + Math.random() * 2.5;
  }

  private updateFlashes(dt: number): void {
    const items = this.flashes.items;
    for (let i = 0; i < this.flashes.count; i++) {
      const f = items[i];
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) f.active = false;
    }
  }

  // ───────── 시설/장애물 (준비 단계에서 설치) ─────────
  freeSlots(): number {
    return TURRET_SLOTS - this.turrets.length;
  }

  addTurret(kind: number): boolean {
    for (let slot = 0; slot < TURRET_SLOTS; slot++) {
      if (this.turrets.some((t) => t.slot === slot)) continue;
      const t = new Turret();
      t.kind = kind;
      t.slot = slot;
      t.hp = t.maxHp = TURRET_DEFS[kind].hp;
      this.turrets.push(t);
      this.relayout();
      return true;
    }
    return false;
  }

  obstacleCount(kind: number): number {
    return this.obstacles.filter((o) => o.kind === kind).length;
  }

  addObstacle(kind: number, x: number, y: number): void {
    const d = OBSTACLE_DEFS[kind];
    const o = new Obstacle();
    o.kind = kind;
    o.x = x;
    o.dy = layout.wallY - y;
    o.radius = d.radius;
    o.hp = o.maxHp = d.hp;
    this.obstacles.push(o);
    this.relayout();
  }

  needsRepair(): boolean {
    return (
      this.wall.hp < this.wall.maxHp ||
      this.turrets.some((t) => t.hp < t.maxHp) ||
      this.obstacles.some((o) => o.hp < o.maxHp)
    );
  }

  repairAll(): void {
    this.wall.hp = Math.min(this.wall.maxHp, this.wall.hp + this.wall.maxHp * 0.3);
    for (const t of this.turrets) t.hp = t.maxHp;
    for (const o of this.obstacles) o.hp = o.maxHp;
  }

  restore(turrets: { kind: number; slot: number; hp: number }[], obstacles: { kind: number; x: number; dy: number; hp: number }[]): void {
    this.turrets = turrets.map((d) => {
      const t = new Turret();
      t.kind = d.kind;
      t.slot = d.slot;
      t.maxHp = TURRET_DEFS[d.kind].hp;
      t.hp = d.hp;
      return t;
    });
    this.obstacles = obstacles.map((d) => {
      const o = new Obstacle();
      o.kind = d.kind;
      o.x = d.x;
      o.dy = d.dy;
      o.radius = OBSTACLE_DEFS[d.kind].radius;
      o.maxHp = OBSTACLE_DEFS[d.kind].hp;
      o.hp = d.hp;
      return o;
    });
    this.relayout();
  }

  /** 화면 크기가 바뀌면 성벽 위치 기준으로 시설·장애물 좌표를 다시 계산 */
  relayout(): void {
    for (const t of this.turrets) {
      t.x = turretSlotX(t.slot);
      t.y = layout.wallY + layout.wallH / 2;
    }
    let minY = Infinity;
    for (const o of this.obstacles) {
      o.y = layout.wallY - o.dy;
      minY = Math.min(minY, o.y - o.radius - 30);
    }
    this.obstacleMinY = minY;
  }

  private cleanupStructures(): void {
    this.turrets = this.turrets.filter((t) => t.alive);
    this.obstacles = this.obstacles.filter((o) => o.alive);
    this.structuresDirty = false;
    this.relayout();
  }
}
