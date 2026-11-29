// 터치/마우스/키보드 입력을 하나로 모은다.
// - 드래그(스와이프): 손가락이 움직인 만큼 조준경을 상대 이동 (트랙패드 방식)
// - 탭: 준비 단계에서 장애물 설치 위치
// - 키보드: 방향키/WASD 조준, 숫자 1~6 스킬, Esc/P 일시정지
import { layout } from './config';

export class InputManager {
  dragX = 0;
  dragY = 0;
  tapX = 0;
  tapY = 0;
  private tapPending = false;
  private skillKey = -1;
  private pausePending = false;
  private readonly keys = new Set<string>();
  private pointerId = -1;
  private lastX = 0;
  private lastY = 0;
  private moved = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.cancel(e));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.keyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  private down(e: PointerEvent): void {
    if (this.pointerId !== -1) return;
    this.pointerId = e.pointerId;
    this.canvas.setPointerCapture(e.pointerId);
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.moved = 0;
    e.preventDefault();
  }

  private move(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.dragX += dx / layout.scale;
    this.dragY += dy / layout.scale;
    this.moved += Math.abs(dx) + Math.abs(dy);
  }

  private up(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId) return;
    if (this.moved < 12) {
      const r = this.canvas.getBoundingClientRect();
      this.tapX = (e.clientX - r.left) / layout.scale;
      this.tapY = (e.clientY - r.top) / layout.scale;
      this.tapPending = true;
    }
    this.pointerId = -1;
  }

  private cancel(e: PointerEvent): void {
    if (e.pointerId === this.pointerId) this.pointerId = -1;
  }

  private keyDown(e: KeyboardEvent): void {
    const c = e.code;
    const m = /^(?:Digit|Numpad)([1-6])$/.exec(c);
    if (m) this.skillKey = Number(m[1]) - 1;
    else if (c === 'Escape' || c === 'KeyP') this.pausePending = true;
    else this.keys.add(c);
    if (c.startsWith('Arrow') || c === 'Space') e.preventDefault();
  }

  axisX(): number {
    let x = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) x -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) x += 1;
    return x;
  }

  axisY(): number {
    let y = 0;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) y -= 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) y += 1;
    return y;
  }

  resetDrag(): void {
    this.dragX = 0;
    this.dragY = 0;
  }

  takeTap(): boolean {
    const t = this.tapPending;
    this.tapPending = false;
    return t;
  }

  takeSkillKey(): number {
    const k = this.skillKey;
    this.skillKey = -1;
    return k;
  }

  takePause(): boolean {
    const p = this.pausePending;
    this.pausePending = false;
    return p;
  }

  clearFrame(): void {
    this.resetDrag();
    this.tapPending = false;
    this.skillKey = -1;
  }
}
