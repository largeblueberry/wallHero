// DOM UI 공통: 전투 스킬 버튼, 장애물 배치 바, 모달·상세 시트, 토스트.
// 준비 단계의 요새 화면은 ui/fortress.ts가 따로 그린다.
import { SKILL_DEFS, skillCooldown } from './defs';
import type { Hero } from './hero';

const $ = (id: string): HTMLElement => document.getElementById(id)!;

export interface UIHandlers {
  onSkill: (i: number) => void;
  /** 장애물 배치 바: 'barricade' | 'thorns' | 'done' */
  onPlace: (what: string) => void;
  onPause: () => void;
}

export class UI {
  readonly bottom = $('bottom');
  modalOpen = false;
  private readonly skillBar = $('skillbar');
  private readonly placeBar = $('placebar');
  private readonly pauseBtn = $('pause');
  private readonly modal = $('modal');
  private readonly card = $('modal-card');
  private readonly toastEl = $('toast');
  private readonly skillBtns: HTMLElement[] = [];
  private readonly skillSubs: HTMLElement[] = [];
  private readonly cdEls: HTMLElement[] = [];
  private readonly lastCd: number[] = [];
  private readonly lastCls: string[] = [];
  private readonly placeBtns = new Map<string, HTMLElement>();
  private actions: Record<string, () => void> = {};
  private sheetMode = false;
  private toastTimer = 0;

  constructor(h: UIHandlers) {
    SKILL_DEFS.forEach((d, i) => {
      const b = document.createElement('button');
      b.className = 'btn';
      b.innerHTML = `<span class="key">${i + 1}</span><span class="ic">${d.icon}</span><span class="nm">${d.name}</span><span class="sub"></span><div class="cd"></div>`;
      // click보다 반응이 빠른 pointerdown 사용 (다른 손가락으로 조준 중에도 누를 수 있음)
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        h.onSkill(i);
      });
      this.skillBar.appendChild(b);
      this.skillBtns.push(b);
      this.skillSubs.push(b.querySelector('.sub') as HTMLElement);
      this.cdEls.push(b.querySelector('.cd') as HTMLElement);
      this.lastCd.push(-1);
      this.lastCls.push('');
    });

    for (const [id, label] of [['barricade', '🪵 바리케이드'], ['thorns', '🌵 가시밭'], ['done', '✅ 완료']]) {
      const b = document.createElement('button');
      b.className = 'btn place' + (id === 'done' ? ' primary' : '');
      b.innerHTML = `<span class="nm">${label}</span><span class="sub"></span>`;
      b.addEventListener('click', () => h.onPlace(id));
      this.placeBar.appendChild(b);
      this.placeBtns.set(id, b);
    }

    this.pauseBtn.addEventListener('click', () => h.onPause());
    this.modal.addEventListener('click', (e) => {
      // 상세 시트는 바깥(어두운 곳)을 누르면 닫힌다
      if (this.sheetMode && e.target === this.modal) {
        this.hideModal();
        return;
      }
      const t = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!t) return;
      const fn = this.actions[t.dataset.act ?? ''];
      if (fn) fn();
    });
  }

  showBar(which: 'skills' | 'place' | 'none'): void {
    this.skillBar.classList.toggle('hidden', which !== 'skills');
    this.placeBar.classList.toggle('hidden', which !== 'place');
    this.pauseBtn.classList.toggle('hidden', which !== 'skills');
  }

  /** 배치 바: 선택된 장애물 강조, 남은 개수 표시 */
  updatePlaceBar(placing: number | null, subs: Record<string, string>): void {
    for (const [id, b] of this.placeBtns) {
      b.classList.toggle('active', (id === 'barricade' && placing === 0) || (id === 'thorns' && placing === 1));
      const s = b.querySelector('.sub') as HTMLElement;
      const text = subs[id] ?? '';
      if (s.textContent !== text) s.textContent = text;
    }
  }

  refreshSkillLabels(hero: Hero): void {
    SKILL_DEFS.forEach((d, i) => {
      const s = hero.skills[i];
      this.skillSubs[i].textContent = s.unlocked ? `${d.mana}MP · Lv${s.level}` : '🔒 미습득';
      this.lastCls[i] = '';
      this.lastCd[i] = -1;
    });
  }

  /** 매 프레임 호출: 값이 바뀐 경우에만 DOM을 건드린다 */
  updateSkills(hero: Hero): void {
    for (let i = 0; i < SKILL_DEFS.length; i++) {
      const s = hero.skills[i];
      const d = SKILL_DEFS[i];
      const cls = !s.unlocked ? 'btn locked' : hero.mana < d.mana ? 'btn nomana' : 'btn';
      if (cls !== this.lastCls[i]) {
        this.skillBtns[i].className = cls;
        this.lastCls[i] = cls;
      }
      const r = s.unlocked && s.cd > 0 ? Math.min(1, s.cd / skillCooldown(d, s.level)) : 0;
      const q = Math.round(r * 50) / 50;
      if (q !== this.lastCd[i]) {
        this.cdEls[i].style.transform = `scaleY(${q})`;
        this.lastCd[i] = q;
      }
    }
  }

  /** 가운데 모달 (확인이 필요한 것: 결과, 이벤트, 선택) */
  showModal(html: string, actions: Record<string, () => void>): void {
    this.open(html, actions, false);
  }

  /** 아래에서 올라오는 상세 시트 (정보 보기). 바깥을 누르면 닫힌다. */
  showSheet(html: string, actions: Record<string, () => void> = {}): void {
    this.open(`<div class="grab"></div>${html}`, { close: () => this.hideModal(), ...actions }, true);
  }

  private open(html: string, actions: Record<string, () => void>, sheet: boolean): void {
    this.card.innerHTML = html;
    this.actions = actions;
    this.sheetMode = sheet;
    this.modal.classList.toggle('sheet', sheet);
    this.modal.classList.remove('hidden');
    this.modalOpen = true;
  }

  hideModal(): void {
    this.modal.classList.add('hidden');
    this.actions = {};
    this.modalOpen = false;
  }

  toast(msg: string, ms = 1800): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }
}
