// DOM UI: 하단 스킬/준비 버튼, 모달(브리핑·강화·결과), 토스트.
// 버튼은 터치하기 쉬운 HTML로 만들고, 게임 화면 자체는 Canvas가 그린다.
import { SKILL_DEFS, skillCooldown } from './defs';
import type { Hero } from './hero';
import { PREP_ACTIONS, PREP_TABS } from './prep';
import type { PrepTab } from './prep';

const $ = (id: string): HTMLElement => document.getElementById(id)!;

export interface UIHandlers {
  onSkill: (i: number) => void;
  onPrep: (id: string) => void;
  onPause: () => void;
}

interface PrepButton {
  el: HTMLElement;
  sub: HTMLElement;
  key: string;
}

export class UI {
  readonly bottom = $('bottom');
  modalOpen = false;
  private readonly skillBar = $('skillbar');
  private readonly prepBar = $('prepbar');
  private readonly pauseBtn = $('pause');
  private readonly modal = $('modal');
  private readonly card = $('modal-card');
  private readonly toastEl = $('toast');
  private readonly skillBtns: HTMLElement[] = [];
  private readonly skillSubs: HTMLElement[] = [];
  private readonly cdEls: HTMLElement[] = [];
  private readonly lastCd: number[] = [];
  private readonly lastCls: string[] = [];
  private readonly prepBtns = new Map<string, PrepButton>();
  private readonly tabBtns = new Map<PrepTab, { el: HTMLElement; badge: HTMLElement }>();
  private prepTab: PrepTab = 'defense';
  private actions: Record<string, () => void> = {};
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

    // 준비 화면 = 탭 줄 (탭들 + 전투 시작) + 현재 탭의 행동 버튼
    const tabRow = document.createElement('div');
    tabRow.className = 'tabs';
    const grid = document.createElement('div');
    grid.className = 'grid';
    this.prepBar.append(tabRow, grid);
    for (const t of PREP_TABS) {
      const b = document.createElement('button');
      b.className = 'tab';
      b.innerHTML = `${t.icon} ${t.name}<span class="badge"></span>`;
      b.addEventListener('click', () => this.setPrepTab(t.id));
      tabRow.appendChild(b);
      this.tabBtns.set(t.id, { el: b, badge: b.querySelector('.badge') as HTMLElement });
    }
    for (const a of PREP_ACTIONS) {
      const b = document.createElement('button');
      if (a.tab === null) {
        b.className = 'tab start';
        b.textContent = `${a.icon} ${a.name}`;
        tabRow.appendChild(b);
      } else {
        b.className = 'btn';
        b.dataset.tab = a.tab;
        b.innerHTML = `<span class="ic">${a.icon}</span><span class="nm">${a.name}</span><span class="sub">${a.sub}</span>`;
        grid.appendChild(b);
      }
      b.addEventListener('click', () => h.onPrep(a.id));
      this.prepBtns.set(a.id, { el: b, sub: (b.querySelector('.sub') as HTMLElement) ?? b, key: '' });
    }
    this.setPrepTab('defense');

    this.pauseBtn.addEventListener('click', () => h.onPause());
    this.modal.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!t) return;
      const fn = this.actions[t.dataset.act ?? ''];
      if (fn) fn();
    });
  }

  showBar(which: 'skills' | 'prep' | 'none'): void {
    this.skillBar.classList.toggle('hidden', which !== 'skills');
    this.prepBar.classList.toggle('hidden', which !== 'prep');
    this.pauseBtn.classList.toggle('hidden', which === 'none');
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

  setPrepTab(tab: PrepTab): void {
    this.prepTab = tab;
    for (const [id, t] of this.tabBtns) t.el.classList.toggle('on', id === tab);
    for (const p of this.prepBtns.values()) {
      const t = p.el.dataset.tab;
      if (t) p.el.classList.toggle('hidden', t !== tab);
    }
  }

  get currentPrepTab(): PrepTab {
    return this.prepTab;
  }

  /** 탭 이름 옆 작은 표시 (예: 주인공 탭에 ★2) */
  setTabBadge(tab: PrepTab, text: string): void {
    const t = this.tabBtns.get(tab);
    if (t && t.badge.textContent !== text) t.badge.textContent = text;
  }

  setPrep(id: string, disabled: boolean, active: boolean, sub?: string): void {
    const p = this.prepBtns.get(id);
    if (!p) return;
    const key = `${disabled}|${active}|${sub ?? ''}`;
    if (p.key === key) return;
    p.key = key;
    p.el.classList.toggle('disabled', disabled);
    p.el.classList.toggle('active', active);
    if (sub !== undefined) p.sub.textContent = sub;
  }

  showModal(html: string, actions: Record<string, () => void>): void {
    this.card.innerHTML = html;
    this.actions = actions;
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
