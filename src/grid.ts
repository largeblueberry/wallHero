// 공간 분할 그리드: 화면을 40x40 칸으로 나눠 "근처 적"만 빠르게 찾는다.
// 적 2000마리 × 투사체 수백 개를 전부 비교하면 느리기 때문.
// 매 프레임 build()로 다시 채우며, 메모리 할당 없이 Int32Array 연결 리스트를 쓴다.
import type { Enemy } from './entities';

const OFFSET_Y = 120; // 화면 위쪽(음수 y)에서 생성되는 적도 담기 위한 여유
const MAX_R = 30; // 가장 큰 적 반지름

export class SpatialGrid {
  private readonly cell = 40;
  private cols = 1;
  private rows = 1;
  private head = new Int32Array(1).fill(-1);
  private readonly next: Int32Array;
  readonly result: Int32Array;
  private items: Enemy[] = [];

  constructor(maxItems: number) {
    this.next = new Int32Array(maxItems);
    this.result = new Int32Array(maxItems);
  }

  resize(w: number, h: number): void {
    this.cols = Math.ceil(w / this.cell) + 1;
    this.rows = Math.ceil((h + OFFSET_Y) / this.cell) + 1;
    this.head = new Int32Array(this.cols * this.rows).fill(-1);
  }

  private cx(x: number): number {
    const c = Math.floor(x / this.cell);
    return c < 0 ? 0 : c >= this.cols ? this.cols - 1 : c;
  }

  private cy(y: number): number {
    const c = Math.floor((y + OFFSET_Y) / this.cell);
    return c < 0 ? 0 : c >= this.rows ? this.rows - 1 : c;
  }

  build(items: Enemy[], count: number): void {
    this.items = items;
    this.head.fill(-1);
    for (let i = 0; i < count; i++) {
      const e = items[i];
      if (!e.active) continue;
      const idx = this.cy(e.y) * this.cols + this.cx(e.x);
      this.next[i] = this.head[idx];
      this.head[idx] = i;
    }
  }

  /** 원 안에 닿는 적의 인덱스를 result에 채우고 개수를 반환. items[result[k]]로 접근. */
  query(x: number, y: number, r: number, layer: number): number {
    let n = 0;
    const items = this.items;
    const x0 = this.cx(x - r - MAX_R);
    const x1 = this.cx(x + r + MAX_R);
    const y0 = this.cy(y - r - MAX_R);
    const y1 = this.cy(y + r + MAX_R);
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        let i = this.head[gy * this.cols + gx];
        while (i !== -1) {
          const e = items[i];
          if (e.active && (e.layer & layer) !== 0) {
            const dx = e.x - x;
            const dy = e.y - y;
            const rr = r + e.radius;
            if (dx * dx + dy * dy <= rr * rr) this.result[n++] = i;
          }
          i = this.next[i];
        }
      }
    }
    return n;
  }

  nearest(x: number, y: number, r: number, layer: number): Enemy | null {
    const n = this.query(x, y, r, layer);
    let best: Enemy | null = null;
    let bd = Infinity;
    for (let k = 0; k < n; k++) {
      const e = this.items[this.result[k]];
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  /** 범위 안에서 성벽에 가장 가까운(y가 가장 큰) 적 */
  frontmost(x: number, y: number, r: number, layer: number): Enemy | null {
    const n = this.query(x, y, r, layer);
    let best: Enemy | null = null;
    for (let k = 0; k < n; k++) {
      const e = this.items[this.result[k]];
      if (!best || e.y > best.y) best = e;
    }
    return best;
  }

  at(k: number): Enemy {
    return this.items[this.result[k]];
  }
}
