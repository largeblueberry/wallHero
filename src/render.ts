// Canvas 2D 렌더링. 수천 마리를 그리기 위해 같은 종류의 적을 하나의 path로 묶어 한 번에 fill 한다.
import { calendarLabel, seasonIcon } from './calendar';
import { AIR, PREP_DAYS, WORLD_W, layout } from './config';
import { BARRICADE, DRAGON, ENEMY_DEFS, OBSTACLE_DEFS, SKILL_DEFS, TURRET_DEFS, skillRadius, skillRange } from './defs';
import { P_ARROW, P_BOLT, P_CANNON, P_FIREBALL } from './entities';
import type { Game } from './game';
import { settings } from './settings';

const TAU = Math.PI * 2;
const DASH = [4, 6];
const DOT = [2, 5];
const NO_DASH: number[] = [];
const SK_FIREBALL = 1;
const SK_FLAME = 2;
const SK_POISON = 5;

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bg = document.createElement('canvas');
  private vignette: CanvasGradient | null = null;
  private dpr = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(layout.cssW * this.dpr);
    const ph = Math.round(layout.cssH * this.dpr);
    this.canvas.width = this.bg.width = pw;
    this.canvas.height = this.bg.height = ph;
    this.buildBackground();
    const H = layout.wallY;
    const g = this.ctx.createRadialGradient(WORLD_W / 2, H / 2, H * 0.2, WORLD_W / 2, H / 2, H * 0.75);
    g.addColorStop(0, 'rgba(120,40,160,0)');
    g.addColorStop(1, 'rgba(120,40,160,0.9)');
    this.vignette = g;
  }

  /** 움직이지 않는 배경은 한 번만 그려두고 매 프레임 복사한다 */
  private buildBackground(): void {
    const c = this.bg.getContext('2d')!;
    const k = this.dpr * layout.scale;
    c.setTransform(k, 0, 0, k, 0, 0);
    const g = c.createLinearGradient(0, 0, 0, layout.wallY);
    g.addColorStop(0, '#182016');
    g.addColorStop(1, '#2a3a22');
    c.fillStyle = g;
    c.fillRect(0, 0, WORLD_W, layout.wallY);
    let seed = 7;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 500; i++) {
      c.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.12)';
      c.fillRect(rnd() * WORLD_W, rnd() * layout.wallY, 2 + rnd() * 3, 2 + rnd() * 3);
    }
    c.fillStyle = '#15151d';
    c.fillRect(0, layout.wallY, WORLD_W, layout.worldH - layout.wallY);
  }

  draw(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    const k = this.dpr * layout.scale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.bg, 0, 0);

    let ox = 0;
    let oy = 0;
    if (w.shake > 0) {
      ox = (Math.random() - 0.5) * 10 * w.shake;
      oy = (Math.random() - 0.5) * 10 * w.shake;
    }
    ctx.setTransform(k, 0, 0, k, ox * k, oy * k);
    ctx.lineCap = 'round';

    if (g.state === 'prep' && g.prep.placing !== null) this.drawBuildZone();
    this.drawZones(g);
    this.drawObstacles(g);
    this.drawEnemies(g, false);
    this.drawGems(g);
    this.drawAirShadows(g);
    this.drawEnemies(g, true);
    this.drawHitFlash(g);
    this.drawDragons(g);
    this.drawProjectiles(g);
    this.drawFlameGlow(g);
    this.drawParticles(g);
    this.drawFlashes(g);
    this.drawWall(g);
    this.drawTurrets(g);
    this.drawHero(g);
    if (g.state === 'battle') {
      this.drawFloats(g);
      this.drawCrosshair(g);
    }

    ctx.setTransform(k, 0, 0, k, 0, 0);
    const hal = g.hero.hallucination;
    if (hal > 0 && g.state === 'battle' && this.vignette) {
      ctx.globalAlpha = hal * (0.35 + 0.1 * Math.sin(g.clock * 3));
      ctx.fillStyle = this.vignette;
      ctx.fillRect(0, 0, WORLD_W, layout.wallY);
      ctx.globalAlpha = 1;
    }
    this.drawHud(g);
    this.drawStats(g);
  }

  // ───────── 유닛 ─────────
  private unitPath(x: number, y: number, r: number, air: boolean): void {
    const ctx = this.ctx;
    if (!air) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, TAU);
    } else {
      // 공중 유닛은 아래를 향한 날개 모양
      ctx.moveTo(x, y + r);
      ctx.lineTo(x - r * 1.3, y - r * 0.7);
      ctx.lineTo(x, y - r * 0.15);
      ctx.lineTo(x + r * 1.3, y - r * 0.7);
      ctx.closePath();
    }
  }

  private drawEnemies(g: Game, air: boolean): void {
    const ctx = this.ctx;
    const w = g.world;
    const items = w.enemies.items;
    const n = w.enemies.count;
    const ph = w.phantoms.items;
    const pn = w.phantoms.count;
    for (let kind = 0; kind < ENEMY_DEFS.length; kind++) {
      if (kind === DRAGON) continue;
      const def = ENEMY_DEFS[kind];
      if ((def.layer === AIR) !== air) continue;
      ctx.beginPath();
      let any = false;
      for (let i = 0; i < n; i++) {
        const e = items[i];
        if (!e.active || e.kind !== kind) continue;
        this.unitPath(e.x, e.y, e.radius, air);
        any = true;
      }
      // 헛것: 진짜 적과 똑같이 그려서 구분할 수 없게 한다
      for (let i = 0; i < pn; i++) {
        const p = ph[i];
        if (!p.active || p.kind !== kind) continue;
        this.unitPath(p.x, p.y, def.radius, air);
        any = true;
      }
      if (any) {
        ctx.fillStyle = def.color;
        ctx.fill();
      }
    }
  }

  /** 방금 맞은 적을 흰색으로 덮어 그린다 (맞은 적만 모아서 한 번에) */
  private drawHitFlash(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    ctx.beginPath();
    let any = false;
    for (let i = 0; i < w.enemies.count; i++) {
      const e = w.enemies.items[i];
      if (!e.active || e.flash <= 0 || e.kind === DRAGON) continue;
      this.unitPath(e.x, e.y, e.radius, e.layer === AIR);
      any = true;
    }
    if (any) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fill();
    }
  }

  private drawFloats(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    if (w.floats.count === 0) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 11px sans-serif';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    for (let i = 0; i < w.floats.count; i++) {
      const f = w.floats.items[i];
      if (!f.active) continue;
      ctx.globalAlpha = Math.min(1, f.life / 0.25);
      const text = String(f.value);
      ctx.strokeText(text, f.x, f.y);
      ctx.fillStyle = f.value >= 100 ? '#ffd34d' : '#ffffff';
      ctx.fillText(text, f.x, f.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  private drawAirShadows(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    ctx.beginPath();
    for (let i = 0; i < w.enemies.count; i++) {
      const e = w.enemies.items[i];
      if (!e.active || e.layer !== AIR) continue;
      ctx.moveTo(e.x + 5 + e.radius, e.y + 14);
      ctx.ellipse(e.x + 5, e.y + 14, e.radius, e.radius * 0.45, 0, 0, TAU);
    }
    for (let i = 0; i < w.phantoms.count; i++) {
      const p = w.phantoms.items[i];
      if (!p.active || ENEMY_DEFS[p.kind].layer !== AIR) continue;
      const r = ENEMY_DEFS[p.kind].radius;
      ctx.moveTo(p.x + 5 + r, p.y + 14);
      ctx.ellipse(p.x + 5, p.y + 14, r, r * 0.45, 0, 0, TAU);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fill();
  }

  private drawDragons(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    const def = ENEMY_DEFS[DRAGON];
    for (let i = 0; i < w.enemies.count; i++) {
      const e = w.enemies.items[i];
      if (!e.active || e.kind !== DRAGON) continue;
      const r = e.radius;
      const flap = Math.sin(g.clock * 6 + e.phase) * 0.3;
      ctx.fillStyle = '#8f2a25';
      ctx.beginPath();
      ctx.moveTo(e.x, e.y - r * 0.2);
      ctx.lineTo(e.x - r * 2.2, e.y - r * (0.7 + flap));
      ctx.lineTo(e.x - r * 0.5, e.y + r * 0.5);
      ctx.closePath();
      ctx.moveTo(e.x, e.y - r * 0.2);
      ctx.lineTo(e.x + r * 2.2, e.y - r * (0.7 + flap));
      ctx.lineTo(e.x + r * 0.5, e.y + r * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = e.flash > 0 ? '#ffd0c8' : def.color;
      ctx.beginPath();
      ctx.ellipse(e.x, e.y, r * 0.55, r, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#f08a60';
      ctx.beginPath();
      ctx.arc(e.x, e.y + r * 0.95, r * 0.35, 0, TAU);
      ctx.fill();
      this.hpBar(e.x - r, e.y - r - 10, r * 2, e.hp / e.maxHp, '#e05040');
    }
  }

  private drawGems(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    ctx.beginPath();
    for (let i = 0; i < w.gems.count; i++) {
      const p = w.gems.items[i];
      if (!p.active) continue;
      ctx.moveTo(p.x, p.y - 3.5);
      ctx.lineTo(p.x + 3, p.y);
      ctx.lineTo(p.x, p.y + 3.5);
      ctx.lineTo(p.x - 3, p.y);
      ctx.closePath();
    }
    ctx.fillStyle = '#5ef2ff';
    ctx.fill();
  }

  private drawProjectiles(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    for (let i = 0; i < w.projectiles.count; i++) {
      const p = w.projectiles.items[i];
      if (!p.active) continue;
      if (p.type === P_ARROW) {
        const a = Math.atan2(p.ty - p.y, p.tx - p.x);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x - Math.cos(a) * 10, p.y - Math.sin(a) * 10);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      } else if (p.type === P_FIREBALL || p.type === P_CANNON) {
        const kk = Math.min(1, p.t / p.dur);
        const gy = p.sy + (p.ty - p.sy) * kk;
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.ellipse(p.x, gy, 4, 2, 0, 0, TAU);
        ctx.fill();
        if (p.type === P_FIREBALL) {
          ctx.fillStyle = '#ff8a3d';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5.5, 0, TAU);
          ctx.fill();
          ctx.fillStyle = '#ffe066';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.5, 0, TAU);
          ctx.fill();
        } else {
          ctx.fillStyle = '#2a2a2a';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3.5, 0, TAU);
          ctx.fill();
        }
      } else {
        const bolt = p.type === P_BOLT;
        const sp = Math.hypot(p.vx, p.vy) || 1;
        ctx.strokeStyle = bolt ? '#cfe8ff' : '#ff5c8a';
        ctx.lineWidth = bolt ? 2 : 3;
        ctx.beginPath();
        ctx.moveTo(p.x - (p.vx / sp) * 7, p.y - (p.vy / sp) * 7);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
    }
  }

  private drawFlameGlow(g: Game): void {
    const w = g.world;
    if (w.flameTime <= 0) return;
    const ctx = this.ctx;
    const def = SKILL_DEFS[SK_FLAME];
    const hx = layout.heroX;
    const hy = layout.heroY - 6;
    ctx.globalAlpha = 0.13;
    ctx.fillStyle = '#ff9933';
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.arc(hx, hy, def.range, w.flameAngle - def.angle, w.flameAngle + def.angle);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  private drawParticles(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    for (let i = 0; i < w.particles.count; i++) {
      const p = w.particles.items[i];
      if (!p.active) continue;
      ctx.globalAlpha = p.life / p.maxLife;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawFlashes(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    for (let i = 0; i < w.flashes.count; i++) {
      const f = w.flashes.items[i];
      if (!f.active) continue;
      const a = f.life / f.maxLife;
      ctx.globalAlpha = a;
      ctx.strokeStyle = f.color;
      if (f.ring) {
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(f.x1, f.y1, f.radius * (1.1 - 0.4 * a), 0, TAU);
        ctx.stroke();
      } else {
        // 번개: 매 프레임 흔들리는 지그재그
        const segs = 10;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(f.x1, f.y1);
        for (let s = 1; s <= segs; s++) {
          const t = s / segs;
          const j = s === segs ? 0 : (Math.random() - 0.5) * 14;
          ctx.lineTo(f.x1 + (f.x2 - f.x1) * t + j, f.y1 + (f.y2 - f.y1) * t + j * 0.3);
        }
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ───────── 구조물 ─────────
  private drawBuildZone(): void {
    const ctx = this.ctx;
    const y0 = layout.buildMinY;
    const h = layout.buildMaxY - y0;
    ctx.fillStyle = 'rgba(255,211,77,0.08)';
    ctx.fillRect(8, y0, WORLD_W - 16, h);
    ctx.strokeStyle = 'rgba(255,211,77,0.6)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash(DASH);
    ctx.strokeRect(8, y0, WORLD_W - 16, h);
    ctx.setLineDash(NO_DASH);
  }

  private drawZones(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    for (let i = 0; i < w.zones.count; i++) {
      const z = w.zones.items[i];
      if (!z.active) continue;
      const a = Math.min(1, z.life / 0.5);
      ctx.globalAlpha = 0.28 * a;
      ctx.fillStyle = '#9b59ff';
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.6 * a;
      ctx.strokeStyle = '#c39bff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private drawObstacles(g: Game): void {
    const ctx = this.ctx;
    for (const o of g.world.obstacles) {
      if (!o.alive) continue;
      const r = o.radius;
      if (o.kind === BARRICADE) {
        ctx.fillStyle = '#8b6a43';
        ctx.fillRect(o.x - r, o.y - r * 0.55, r * 2, r * 1.1);
        ctx.strokeStyle = '#5a4128';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(o.x - r, o.y - r * 0.55);
        ctx.lineTo(o.x + r, o.y + r * 0.55);
        ctx.moveTo(o.x + r, o.y - r * 0.55);
        ctx.lineTo(o.x - r, o.y + r * 0.55);
        ctx.stroke();
        if (o.hp < o.maxHp) this.hpBar(o.x - r, o.y + r * 0.55 + 2, r * 2, o.hp / o.maxHp, '#d9a066');
      } else {
        ctx.fillStyle = 'rgba(60,95,45,0.55)';
        ctx.beginPath();
        ctx.arc(o.x, o.y, r, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#1f3318';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let s = 0; s < 7; s++) {
          const a = s * 0.9 + o.x;
          const d = r * (0.25 + ((s * 37) % 10) / 14);
          const x = o.x + Math.cos(a) * d;
          const y = o.y + Math.sin(a) * d;
          ctx.moveTo(x - 3, y - 3);
          ctx.lineTo(x + 3, y + 3);
          ctx.moveTo(x + 3, y - 3);
          ctx.lineTo(x - 3, y + 3);
        }
        ctx.stroke();
      }
    }
  }

  private drawWall(g: Game): void {
    const ctx = this.ctx;
    const y = layout.wallY;
    const h = layout.wallH;
    const ratio = g.wall.hp / g.wall.maxHp;
    ctx.fillStyle = ratio > 0.5 ? '#7d7d8c' : ratio > 0.25 ? '#7d6a66' : '#7d5555';
    ctx.fillRect(0, y, WORLD_W, h);
    ctx.fillStyle = '#9a9aab';
    for (let x = 0; x < WORLD_W; x += 24) ctx.fillRect(x + 3, y - 6, 14, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(0, y + h - 5, WORLD_W, 5);
    if (ratio < 0.6) {
      ctx.strokeStyle = 'rgba(20,20,20,0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const cracks = Math.ceil((0.6 - ratio) * 15);
      for (let c = 0; c < cracks; c++) {
        const cx = ((c * 97) % 340) + 10;
        ctx.moveTo(cx, y + 2);
        ctx.lineTo(cx + 5, y + 9);
        ctx.lineTo(cx - 2, y + 15);
        ctx.lineTo(cx + 4, y + h - 3);
      }
      ctx.stroke();
    }
  }

  private drawTurrets(g: Game): void {
    const ctx = this.ctx;
    for (const t of g.world.turrets) {
      if (!t.alive) continue;
      const d = TURRET_DEFS[t.kind];
      ctx.fillStyle = '#4a4a58';
      ctx.fillRect(t.x - 10, t.y - 10, 20, 20);
      ctx.strokeStyle = '#dddddd';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(t.x, t.y);
      ctx.lineTo(t.x + Math.cos(t.aim) * 14, t.y + Math.sin(t.aim) * 14);
      ctx.stroke();
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(t.x, t.y, 7, 0, TAU);
      ctx.fill();
      if (t.hp < t.maxHp) this.hpBar(t.x - 10, t.y + 12, 20, t.hp / t.maxHp, '#8fbf6a');
    }
  }

  private drawHero(g: Game): void {
    const ctx = this.ctx;
    const x = layout.heroX;
    const y = layout.heroY;
    const a = Math.atan2(g.aimY - y, g.aimX - x);
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 17, y + Math.sin(a) * 17);
    ctx.stroke();
    ctx.fillStyle = '#2b6cb0';
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#4aa3ff';
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffe0b0';
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * 3, y + Math.sin(a) * 3, 4, 0, TAU);
    ctx.fill();
  }

  /** 지금 쓸 수 있는 범위형 스킬의 범위를 조준경 위에 미리 보여준다 */
  private drawRangePreview(g: Game): void {
    const ctx = this.ctx;
    const h = g.hero;
    const ready = (i: number): boolean => {
      const s = h.skills[i];
      return s.unlocked && s.cd <= 0 && h.mana >= SKILL_DEFS[i].mana;
    };
    ctx.lineWidth = 1.5;
    ctx.setLineDash(DOT);
    if (ready(SK_FLAME) && g.world.flameTime <= 0) {
      const d = SKILL_DEFS[SK_FLAME];
      const hx = layout.heroX;
      const hy = layout.heroY - 6;
      const a = Math.atan2(g.aimY - hy, g.aimX - hx);
      ctx.strokeStyle = 'rgba(255,179,71,0.35)';
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.arc(hx, hy, skillRange(d, h.skills[SK_FLAME].level), a - d.angle, a + d.angle);
      ctx.closePath();
      ctx.stroke();
    }
    for (const i of [SK_FIREBALL, SK_POISON]) {
      if (!ready(i)) continue;
      ctx.strokeStyle = i === SK_FIREBALL ? 'rgba(255,138,61,0.55)' : 'rgba(155,89,255,0.55)';
      ctx.beginPath();
      ctx.arc(g.aimX, g.aimY, skillRadius(SKILL_DEFS[i], h.skills[i].level), 0, TAU);
      ctx.stroke();
    }
    ctx.setLineDash(NO_DASH);
  }

  private drawCrosshair(g: Game): void {
    const ctx = this.ctx;
    const x = g.aimX;
    const y = g.aimY;
    if (settings.rangePreview) this.drawRangePreview(g);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash(DASH);
    ctx.beginPath();
    ctx.moveTo(layout.heroX, layout.heroY - 6);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    ctx.strokeStyle = g.hero.hallucination > 0 ? '#e0b0ff' : '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, TAU);
    ctx.moveTo(x - 19, y);
    ctx.lineTo(x - 7, y);
    ctx.moveTo(x + 7, y);
    ctx.lineTo(x + 19, y);
    ctx.moveTo(x, y - 19);
    ctx.lineTo(x, y - 7);
    ctx.moveTo(x, y + 7);
    ctx.lineTo(x, y + 19);
    ctx.stroke();
    ctx.fillStyle = '#ff5555';
    ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  }

  // ───────── HUD ─────────
  private hpBar(x: number, y: number, w: number, ratio: number, color: string): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x, y, w, 3);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * Math.max(0, ratio), 3);
  }

  private icon(x: number, y: number, kind: number): void {
    const ctx = this.ctx;
    const def = ENEMY_DEFS[kind];
    ctx.fillStyle = def.color;
    ctx.beginPath();
    this.unitPath(x, y, kind === DRAGON ? 6 : 5, def.layer === AIR);
    ctx.fill();
  }

  private drawHud(g: Game): void {
    const ctx = this.ctx;
    const w = g.world;
    const top = layout.fieldTop;
    ctx.fillStyle = 'rgba(10,10,16,0.82)';
    ctx.fillRect(0, 0, WORLD_W, top);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`${seasonIcon(g.stage)} STAGE ${g.stage}`, 8, 13);

    // 남은 적 (종류 + 숫자). 정신력이 낮으면 숫자가 부정확해진다.
    const battle = g.state === 'battle';
    const counts = battle ? w.remaining : g.upcoming;
    const hal = g.hero.hallucination;
    ctx.font = 'bold 12px sans-serif';
    let x = 100;
    for (let kind = 0; kind < counts.length; kind++) {
      if (battle ? !w.stageKinds.includes(kind) : counts[kind] <= 0) continue;
      let c = counts[kind];
      let text: string;
      if (battle && hal > 0.8 && Math.sin(g.clock * 3 + kind) > 0.2) text = '??';
      else if (!battle && !g.intelKnows(kind, 'count')) text = '???'; // 정찰 실패로 모르는 숫자
      else {
        if (battle && hal > 0.3 && c > 0) c = Math.max(0, c + Math.round(Math.sin(g.clock * 0.9 + kind * 1.7) * hal * 10));
        text = String(c);
      }
      if (!battle && !g.intelKnows(kind, 'kind')) {
        ctx.fillStyle = '#666';
        ctx.beginPath();
        ctx.arc(x + 5, 13, 5, 0, Math.PI * 2);
        ctx.fill();
      } else this.icon(x + 5, 13, kind);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, x + 13, 13);
      x += 13 + ctx.measureText(text).width + 12;
    }

    // 성벽 내구도
    const ratio = g.wall.hp / g.wall.maxHp;
    const bw = WORLD_W - 60;
    ctx.fillStyle = '#33333f';
    ctx.fillRect(8, 26, bw, 11);
    ctx.fillStyle = ratio > 0.5 ? '#6f9f55' : ratio > 0.25 ? '#c9a03a' : '#c9453a';
    ctx.fillRect(8, 26, bw * ratio, 11);
    ctx.fillStyle = '#ffffff';
    ctx.font = '9px sans-serif';
    ctx.fillText(`성벽 ${Math.ceil(g.wall.hp)} / ${g.wall.maxHp}`, 12, 32);

    if (battle && w.boss) {
      const b = w.boss;
      ctx.fillStyle = '#ffb0a0';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText('🐉 드래곤', 8, top + 10);
      ctx.fillStyle = '#33333f';
      ctx.fillRect(64, top + 6, WORLD_W - 72, 8);
      ctx.fillStyle = '#d9433b';
      ctx.fillRect(64, top + 6, (WORLD_W - 72) * (b.hp / b.maxHp), 8);
    }

    if (battle && w.combo >= 5) {
      const size = 13 + Math.min(9, w.combo / 25);
      ctx.textAlign = 'right';
      ctx.font = `bold ${size.toFixed(0)}px sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      const text = `${w.combo} COMBO`;
      const cy = top + (w.boss ? 28 : 14);
      ctx.strokeText(text, WORLD_W - 8, cy);
      ctx.fillStyle = w.combo >= 50 ? '#ff9f43' : '#ffd34d';
      ctx.fillText(text, WORLD_W - 8, cy);
      ctx.textAlign = 'left';
    }

    if (g.state === 'prep') {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd34d';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText(g.prep.label(), WORLD_W / 2, top + 24);
      const pw = 220;
      ctx.fillStyle = '#33333f';
      ctx.fillRect(WORLD_W / 2 - pw / 2, top + 40, pw, 5);
      ctx.fillStyle = '#ffd34d';
      ctx.fillRect(WORLD_W / 2 - pw / 2, top + 40, pw * (g.prep.daysLeft / PREP_DAYS), 5);
      ctx.fillStyle = '#b8b8c8';
      ctx.font = '11px sans-serif';
      const food = g.foodMonths;
      ctx.fillText(`${calendarLabel(g.stage)} · 🔨 ${g.prep.labor}/${g.prep.laborMax} · 🍞 ${food.toFixed(1)}달치`, WORLD_W / 2, top + 58);
      if (g.prep.placing !== null) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '12px sans-serif';
        ctx.fillText(`노란 영역을 탭해서 ${OBSTACLE_DEFS[g.prep.placing].name} 설치`, WORLD_W / 2, top + 78);
      }
      ctx.textAlign = 'left';
    }

    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#ffffff';
    ctx.font = '10px sans-serif';
    ctx.fillText(`${g.fps} fps · 적 ${w.enemies.count}`, 6, layout.wallY - 14);
    ctx.globalAlpha = 1;
  }

  private drawStats(g: Game): void {
    const ctx = this.ctx;
    const h = g.hero;
    const y = layout.statsY;
    const colW = (WORLD_W - 16 - 12) / 3;
    const bars: [string, number, number, string][] = [
      ['마나', h.mana, h.maxMana, '#4a8cff'],
      ['스태미나', h.stamina, h.maxStamina, '#5ccf6a'],
      ['정신력', h.sanity, h.maxSanity, '#b06cff'],
    ];
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = '10px sans-serif';
    for (let i = 0; i < 3; i++) {
      const [label, v, max, color] = bars[i];
      const x = 8 + i * (colW + 6);
      const warn = (i === 2 && v < 50) || (i === 1 && v < 20);
      ctx.fillStyle = warn && Math.sin(g.clock * 8) > 0 ? '#ff7070' : '#b8b8c8';
      ctx.fillText(`${label} ${Math.round(v)}`, x, y + 6);
      ctx.fillStyle = '#2a2a36';
      ctx.fillRect(x, y + 12, colW, 6);
      ctx.fillStyle = color;
      ctx.fillRect(x, y + 12, colW * Math.max(0, v / max), 6);
    }
    const y2 = y + 30;
    ctx.fillStyle = '#ffd34d';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`💰 ${h.gold}`, 8, y2);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`Lv ${h.level}`, 80, y2);
    ctx.fillStyle = '#2a2a36';
    ctx.fillRect(116, y2 - 3, 120, 6);
    ctx.fillStyle = '#5ef2ff';
    ctx.fillRect(116, y2 - 3, 120 * (h.xp / h.xpToNext()), 6);
    if (h.upgradePoints > 0) {
      ctx.fillStyle = '#ffd34d';
      ctx.fillText(`★${h.upgradePoints} 강화 가능`, 246, y2);
    }
  }
}
