// 오브젝트 풀: 적·투사체·파티클 등을 매번 new 하지 않고 재사용해서 GC 렉을 막는다.
// (안드로이드 RecyclerView가 ViewHolder를 재사용하는 것과 같은 아이디어)
//
// 사용법:
//   const e = pool.spawn();     // 비활성 객체를 꺼내 활성화 (없으면 생성, max 도달 시 null)
//   e.active = false;           // 죽일 때는 플래그만 끈다
//   pool.compact();             // 프레임 끝에 한 번: 비활성 객체를 회수
// items[0..count) 가 활성 객체 목록이다.

export interface Poolable {
  active: boolean;
}

export class Pool<T extends Poolable> {
  readonly items: T[] = [];
  count = 0;
  private readonly free: T[] = [];
  private total = 0;

  constructor(
    private readonly factory: () => T,
    prealloc: number,
    private readonly max: number,
  ) {
    for (let i = 0; i < prealloc; i++) {
      this.free.push(factory());
      this.total++;
    }
  }

  spawn(): T | null {
    let o = this.free.pop();
    if (!o) {
      if (this.total >= this.max) return null;
      o = this.factory();
      this.total++;
    }
    o.active = true;
    this.items[this.count++] = o;
    return o;
  }

  compact(): void {
    let w = 0;
    for (let i = 0; i < this.count; i++) {
      const o = this.items[i];
      if (o.active) this.items[w++] = o;
      else this.free.push(o);
    }
    this.count = w;
  }

  clear(): void {
    for (let i = 0; i < this.count; i++) this.items[i].active = false;
    this.compact();
  }
}
