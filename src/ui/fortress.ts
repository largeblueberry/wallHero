// 🏰 요새 화면: 준비 단계(7일) 전용 전체 화면 (단계 2.5, decisions D46).
// 시안 mockups/fortress.html을 실제 데이터로 그린다.
//
// 구조: 상단(날짜·남은 시간·자원) / 할 일 알림 / 정찰 요약 / 탭 내용(큰 카드) / 전투 시작 + 하단 탭
// - 그리기만 한다. 버튼은 data-act / data-arg로 표시하고, 눌리면 onAct(act, arg)로 game에 넘긴다.
// - 준비 단계는 시간이 행동할 때만 흐르므로 매 프레임 그리지 않고, 무언가 바뀔 때만 render() 한다.
import { SEASONS, monthOf, monthRange, seasonOfMonth, yearOf } from '../calendar';
import { COLONY } from '../colony';
import { PREP_DAYS, TURRET_SLOTS } from '../config';
import { BARRICADE, ENEMY_DEFS, OBSTACLE_DEFS, THORNS } from '../defs';
import { CROPS, CROP_IDS, MEALS, MEAL_IDS } from '../farm';
import type { Game } from '../game';
import { PREP_ACTIONS, PREP_TABS, costText } from '../prep';
import { SCIENCE } from '../science';
import type { PrepId, PrepTab } from '../prep';

const pct = (v: number): number => Math.max(0, Math.min(100, v * 100));
const bar = (ratio: number, color: string): string => `<div class="bar"><i style="width:${pct(ratio)}%;background:${color}"></i></div>`;
const stepper = (act: string, arg: string, n: number): string =>
  `<div class="stepper"><button data-act="${act}" data-arg="${arg}:-1">−</button><div class="v">${n}<small>명</small></div><button data-act="${act}" data-arg="${arg}:1">+</button></div>`;
const info = (arg: string): string => `<button class="info" data-act="info" data-arg="${arg}">i</button>`;

interface Alert {
  text: string;
  tab: PrepTab;
  red?: boolean;
}

export class FortressView {
  tab: PrepTab = 'defense';
  private readonly root: HTMLElement;

  constructor(onAct: (act: string, arg: string) => void) {
    this.root = document.getElementById('fortress')!;
    this.root.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!t) return;
      onAct(t.dataset.act ?? '', t.dataset.arg ?? '');
    });
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  show(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
  }

  render(g: Game): void {
    const main = this.root.querySelector('main');
    const scroll = main ? main.scrollTop : 0;
    this.root.innerHTML = `${this.header(g)}<main>${this.alertsHtml(g)}${this.intel(g)}${this.page(g)}</main>${this.footer(g)}`;
    const m = this.root.querySelector('main');
    if (m) m.scrollTop = scroll;
  }

  // ───────── 상단 ─────────
  private header(g: Game): string {
    const month = monthOf(g.stage);
    const s = SEASONS[seasonOfMonth(month)];
    const food = g.foodMonths;
    const c = g.colony;
    return `<header>
      <div class="row">
        <div class="date">${s.icon} ${month}월 <small>${s.name} · ${yearOf(g.stage)}년차 · STAGE ${g.stage}</small></div>
        <div class="icon-btn"><button data-act="settings">⚙️</button><button data-act="pause">⏸</button></div>
      </div>
      <div class="days">
        <div class="label"><span>⚔️ 적 도착까지</span><b>${g.prep.timeLeftText()}</b></div>
        ${bar(g.prep.daysLeft / PREP_DAYS, 'var(--gold)')}
      </div>
      <div class="res">
        <span>💰 ${g.hero.gold}</span>
        <span>🔨 ${g.prep.labor}/${g.prep.laborMax}</span>
        <span class="${food < 2 ? 'warn' : ''}">🍞 ${food.toFixed(1)}달</span>
        <span>📣 ${Math.round(c.reputation)}</span>
        <span>👥 ${g.population}</span>
        <span>🪖 사기 ${Math.round(c.morale)}</span>
      </div>
    </header>`;
  }

  /** 지금 챙겨야 할 것들. 탭 배지와 알림 줄에 같이 쓴다. */
  alerts(g: Game): Alert[] {
    const out: Alert[] = [];
    const month = monthOf(g.stage);
    for (const k of CROP_IDS) {
      if (CROPS[k].plant.includes(month) && !g.farm.fields[k]) {
        out.push({ text: `🌱 ${CROPS[k].name} 파종기${g.farm.assign[k] ? '' : '!'}`, tab: 'farm' });
      }
    }
    if (g.foodMonths < 2) out.push({ text: `🍞 식량 ${g.foodMonths.toFixed(1)}달치`, tab: 'farm', red: true });
    if (g.hero.upgradePoints > 0) out.push({ text: `★${g.hero.upgradePoints} 강화 가능`, tab: 'hero' });
    if (!g.prep.lootDone && g.colony.lootGold > 0) out.push({ text: `💰 전리품 ${g.colony.lootGold}G`, tab: 'defense' });
    if (g.wall.hp < g.wall.maxHp * 0.6) out.push({ text: `🏰 성벽 ${Math.round((g.wall.hp / g.wall.maxHp) * 100)}%`, tab: 'defense', red: true });
    if (g.science.library && g.science.scientists === 0) out.push({ text: '📜 과학자 없음', tab: 'science' });
    if (g.colony.idle > 0) out.push({ text: `🏠 대기 주민 ${g.colony.idle}명`, tab: 'people' });
    if (g.hero.sanity < 50) out.push({ text: `🧠 정신력 ${Math.round(g.hero.sanity)}`, tab: 'hero', red: true });
    return out;
  }

  private alertsHtml(g: Game): string {
    const list = this.alerts(g);
    if (!list.length) return '';
    return `<div class="alerts">${list.map((a) => `<button class="${a.red ? 'red' : ''}" data-act="tab" data-arg="${a.tab}">${a.text}</button>`).join('')}</div>`;
  }

  private intel(g: Game): string {
    const parts: string[] = [];
    g.upcoming.forEach((c, kind) => {
      if (c <= 0) return;
      const d = ENEMY_DEFS[kind];
      const name = g.intelKnows(kind, 'kind') ? d.name : '???';
      const count = g.intelKnows(kind, 'count') ? String(c) : '???';
      parts.push(`${name} ${count}`);
    });
    return `<div class="intel" data-act="intel">🔭 <span><b>다음 적</b> ${parts.join(' · ')}</span><span class="go">정찰 보고 ›</span></div>`;
  }

  // ───────── 하단 ─────────
  private footer(g: Game): string {
    const counts = new Map<PrepTab, number>();
    for (const a of this.alerts(g)) counts.set(a.tab, (counts.get(a.tab) ?? 0) + 1);
    const tabs = PREP_TABS.map((t) => {
      const n = counts.get(t.id) ?? 0;
      const dot = n ? `<span class="dot">${n}</span>` : '';
      return `<button class="${t.id === this.tab ? 'on' : ''}" data-act="tab" data-arg="${t.id}"><span class="i">${t.icon}</span>${t.name}${dot}</button>`;
    }).join('');
    return `<footer><button class="start" data-act="start">⚔️ 전투 시작</button><nav>${tabs}</nav></footer>`;
  }

  // ───────── 탭 내용 ─────────
  private page(g: Game): string {
    switch (this.tab) {
      case 'defense':
        return this.defense(g);
      case 'people':
        return this.people(g);
      case 'farm':
        return this.farmPage(g);
      case 'science':
        return this.science(g);
      case 'hero':
        return this.heroPage(g);
    }
  }

  /** 비용이 드는 행동 버튼. 못 하는 상태면 흐리게 (누르면 이유를 알려줌) */
  private act(g: Game, id: PrepId, label: string, primary = false, cost = costText(PREP_ACTIONS[id])): string {
    const blocked = g.actionBlock(id) !== null;
    return `<button class="act ${primary ? 'primary' : ''} ${blocked ? 'dis' : ''}" data-act="do" data-arg="${id}">${label}<span class="cost">${cost}</span></button>`;
  }

  private defense(g: Game): string {
    const w = g.wall;
    const ratio = w.hp / w.maxHp;
    const turrets = g.world.turrets;
    const slots = Array.from({ length: TURRET_SLOTS }, (_, i) => {
      const t = turrets.find((x) => x.slot === i);
      return t ? `<span class="on">${t.kind === 0 ? '💣' : '🎯'}</span>` : '<span>+</span>';
    }).join('');
    const ob = (kind: number, icon: string, desc: string): string => {
      const d = OBSTACLE_DEFS[kind];
      const a = PREP_ACTIONS[kind === BARRICADE ? 'barricade' : 'thorns'];
      return `<div class="card"><div class="top"><span class="ic">${icon}</span><div class="name">${d.name}<small>${g.world.obstacleCount(kind)} / ${d.max}</small></div></div>
        <div class="meta">${desc}<br>${costText(a)}</div></div>`;
    };
    const c = g.colony;
    const lootReady = !g.prep.lootDone && c.lootGold > 0;
    const loot = g.prep.lootDone
      ? '<div class="meta">이번 달은 회수를 마쳤어요.</div>'
      : c.lootGold > 0
        ? `<div class="meta"><b>${c.lootGold}G</b> · 기습 위험 <b class="bad">${Math.round(c.lootRiskChance * 100)}%</b></div>${this.act(g, 'loot', '공병 보내기')}`
        : '<div class="meta">회수할 전리품이 없어요. (전투에서 얻은 골드의 절반이 다음 달 전리품이 돼요)</div>';
    return `<section>
      <div class="card wide">${info('wall')}
        <div class="top"><span class="ic">🏰</span><div class="name">성벽<small>내구도 ${Math.ceil(w.hp)} / ${w.maxHp}</small></div></div>
        ${bar(ratio, ratio > 0.5 ? '#6f9f55' : ratio > 0.25 ? '#c9a03a' : '#c9453a')}
        ${this.act(g, 'repair', '🧱 수리', false, `+30% · ${costText(PREP_ACTIONS.repair)}`)}
      </div>
      <h3>성벽 위 포탑 (${turrets.length}/${TURRET_SLOTS})</h3>
      <div class="card wide">
        <div class="slots">${slots}</div>
        <div class="grid">${this.act(g, 'cannon', '💣 지상')}${this.act(g, 'ballista', '🎯 대공')}</div>
        <div class="meta">💣 지상만 · 성벽에 가장 가까운 적 / 🎯 공중 우선 · 유도탄</div>
      </div>
      <h3>성벽 앞 장애물</h3>
      <div class="grid">${ob(BARRICADE, '🪵', '지상 적을 막음')}${ob(THORNS, '🌵', '지상 적 감속·피해')}</div>
      <button class="act primary" data-act="place">🗺️ 전장에서 배치하기<span class="cost">탭해서 설치</span></button>
      <h3>전리품</h3>
      <div class="card wide ${lootReady ? 'hl' : ''}">${info('loot')}
        <div class="top"><span class="ic">💰</span><div class="name">전리품 회수<small>지난 전투에서 남은 것</small></div></div>
        ${loot}
      </div>
    </section>`;
  }

  private people(g: Game): string {
    const c = g.colony;
    const pop = Math.max(1, g.population);
    const seg = (n: number, color: string): string => `<i style="width:${(n / pop) * 100}%;background:${color}"></i>`;
    const next = c.arrivalsFor(c.reputation);
    const nextText = next > 0 ? `매달 ${next}명 합류` : next === 0 ? '새로 오는 사람 없음' : `매달 ${-next}명 이탈`;
    const role = (id: 'engineer' | 'scout', icon: string, name: string, lines: string): string => {
      const r = c.roles[id];
      const xp = r.level >= COLONY.maxRoleLevel ? '최고 레벨' : `경험 ${r.xp}/${c.xpToNext(r.level)}`;
      return `<div class="card">${info(id)}
        <div class="top"><span class="ic">${icon}</span><div class="name">${name}<small>Lv${r.level} · ${xp}</small></div></div>
        <div class="meta">${lines}</div>${stepper('role', id, r.count)}</div>`;
    };
    return `<section>
      <div class="card wide">${info('residents')}
        <div class="top"><span class="ic">👥</span><div class="name">요새 인구 ${g.population}명<small>평판 ${Math.round(c.reputation)} → ${nextText}</small></div></div>
        <div class="stack">${seg(c.roles.engineer.count, '#c0874a')}${seg(c.roles.scout.count, '#5aa0d0')}${seg(g.farm.farmers, '#6fbf5a')}${seg(g.science.scientists, '#b48be0')}${seg(c.idle, '#777')}</div>
        <div class="meta">🔨 공병 ${c.roles.engineer.count} · 🔭 정찰병 ${c.roles.scout.count} · 🧑‍🌾 농부 ${g.farm.farmers}${g.science.scientists ? ` · 📜 과학자 ${g.science.scientists}` : ''} · 🏠 대기 <b>${c.idle}</b></div>
      </div>
      <div class="grid">
        ${role('engineer', '🔨', '공병', `노동력 <b>${g.prep.labor}/${g.prep.laborMax}</b><br>기습 위험 ${Math.round(c.lootRiskChance * 100)}%`)}
        ${role('scout', '🔭', '정찰병', `사망 위험 ${Math.round(c.scoutDeathChance * 100)}%<br>정보 중복 ${c.scoutRedundancy}명`)}
      </div>
      <h3>보이지 않는 사람들</h3>
      <div class="card wide">${info('soldiers')}
        <div class="top"><span class="ic">🪖</span><div class="name">병사<small>포탑을 운용 · 밥은 먹어요 (${c.soldierEaters(g.world.turrets.length)}명분)</small></div></div>
        <div class="meta">사기 <b>${Math.round(c.morale)}</b></div>${bar(c.morale / 100, 'var(--green)')}
        <div class="meta">숙련 <b>Lv${c.profLevel}</b> · 포탑 연사 <b>×${c.turretRateMul.toFixed(2)}</b></div>
      </div>
    </section>`;
  }

  private farmPage(g: Game): string {
    const f = g.farm;
    const total = Math.max(1, f.totalStock);
    const colors: Record<string, string> = { potato: '#c9a04a', wheat: '#e8d27a', corn: '#f0b429', rice: '#f4f4f4' };
    const stack = CROP_IDS.map((k) => `<i style="width:${(f.stock[k] / total) * 100}%;background:${colors[k]}"></i>`).join('');
    const food = g.foodMonths;
    const meals = MEAL_IDS.map((id) => {
      const m = MEALS[id];
      const fx = id === 'lean' ? `×${m.mul} · 사기${m.morale}` : `×${m.mul} · 💪+${m.stamina}`;
      return `<button class="${f.meal === id ? 'on' : ''}" data-act="meal" data-arg="${id}">${m.icon} ${m.name}<small>${fx}</small></button>`;
    }).join('');
    const month = monthOf(g.stage);
    const crops = CROP_IDS.map((k) => {
      const d = CROPS[k];
      const field = f.fields[k];
      const sowable = d.plant.includes(month) && !field;
      const status = field
        ? `<div class="meta">🌱 자라는 중 <b>${field.age}/${d.grow}</b> · 예상 ${f.expectedYield(k, field.planted)}</div>${bar(field.age / d.grow, 'var(--green)')}`
        : sowable
          ? `<div class="meta gold">🌱 <b>지금 파종기!</b><br>전투 시작 때 심어요</div>`
          : `<div class="meta">빈 밭 · 다음 파종 ${monthRange(d.plant)}</div>`;
      return `<div class="card ${sowable ? 'hl' : ''}">${info(k)}
        <div class="top"><span class="ic">${d.icon}</span><div class="name">${d.name}<small>${monthRange(d.plant)} 파종 · ${d.grow}달</small></div></div>
        ${status}${stepper('farmer', k, f.assign[k])}</div>`;
    }).join('');
    return `<section>
      <div class="card wide">${info('storage')}
        <div class="top"><span class="ic">📦</span><div class="name">창고 ${Math.round(f.totalStock)}<small>한 달에 ${f.need(g.eaters)} 먹음 → <b class="${food < 2 ? 'bad' : ''}">${food.toFixed(1)}달치</b></small></div></div>
        <div class="stack">${stack}</div>
        <div class="meta">${CROP_IDS.map((k) => `${CROPS[k].icon} ${Math.round(f.stock[k])}`).join(' · ')}</div>
        <div class="meals">${meals}</div>
      </div>
      <h3>밭 (농부 ${f.farmers}명 · 대기 ${g.colony.idle}명 · 농사 Lv${f.level})</h3>
      <div class="grid">${crops}</div>
    </section>`;
  }

  private science(g: Game): string {
    const s = g.science;
    const month = monthOf(g.stage);
    const next = s.nextCost;
    const build = next
      ? this.act(g, 'library', s.library ? `📜 서고 Lv${s.library + 1}로` : '📜 서고 짓기', !s.library, costText(g.costOf('library')))
      : '<div class="meta">최고 레벨이에요.</div>';
    const lib = s.library
      ? `<div class="meta">과학자 <b>${s.scientists}/${s.seats}</b>명 · 매달 <b>🔬+${s.perMonth}</b><br>유지비 ${s.upkeep(month)}G/달${seasonOfMonth(month) === 3 ? ' <span class="bad">(겨울 난방비 2배)</span>' : ''}</div>${stepper('sci', 'n', s.scientists)}`
      : '<div class="meta">아직 서고가 없어요. 짓고 나면 대기 주민을 과학자로 배치해서 매달 과학을 쌓을 수 있어요.</div>';
    const spec = s.specimenCount
      ? `<div class="meta">연구 대기 <b>${s.specimenCount}개</b> (🔬${s.specimens})${s.library && s.scientists ? ' · 달 말에 연구' : ' · <span class="bad">과학자가 있어야 연구</span>'}</div>`
      : '<div class="meta">전리품을 회수하면 몬스터 표본이 생겨요. 기습한 놈은 표본이 하나 더.</div>';
    const labs = [['🌿', '약초원', '의학'], ['⚒️', '공방', '토목'], ['🔭', '관측탑', '천문·기상'], ['⚗️', '연금실', '원소']]
      .map(([ic, n, f]) => `<div class="card locked"><div class="top"><span class="ic">${ic}</span><div class="name">${n}<small>${f}</small></div></div><div class="meta">3a-2에서</div></div>`)
      .join('');
    return `<section>
      <div class="card wide"><div class="top"><span class="ic">🔬</span><div class="name">과학 ${s.points}<small>쌓인 과학 · 연구 목록은 다음 업데이트에서</small></div></div></div>
      <div class="card wide ${!s.library ? 'hl' : ''}">${info('library')}
        <div class="top"><span class="ic">📜</span><div class="name">서고<small>${s.library ? `Lv${s.library} / ${SCIENCE.maxLibraryLevel}` : '아직 없음'}</small></div></div>
        ${lib}${build}
      </div>
      <div class="card wide"><div class="top"><span class="ic">🧪</span><div class="name">몬스터 표본</div></div>${spec}</div>
      <h3>연구동 (자리 3칸 · 4종 중 3개)</h3>
      <div class="grid">${labs}</div>
    </section>`;
  }

  private heroPage(g: Game): string {
    const h = g.hero;
    const sanityNote = h.sanity < 50 ? ' <span class="bad">· 헛것이 보이기 시작</span>' : '';
    return `<section>
      <div class="card wide">
        <div class="top"><span class="ic">🧙</span><div class="name">성벽의 영웅<small>Lv${h.level} · 강화 포인트 ★${h.upgradePoints}</small></div></div>
        <div class="meta">마나 ${Math.round(h.mana)} / ${h.maxMana}</div>${bar(h.mana / h.maxMana, 'var(--blue)')}
        <div class="meta">스태미나 ${Math.round(h.stamina)} / ${h.maxStamina}</div>${bar(h.stamina / h.maxStamina, 'var(--green)')}
        <div class="meta">정신력 ${Math.round(h.sanity)} / ${h.maxSanity}${sanityNote}</div>${bar(h.sanity / h.maxSanity, 'var(--purple)')}
      </div>
      <h3>주인공의 7일</h3>
      ${this.act(g, 'upgrade', '⭐ 스킬 강화', h.upgradePoints > 0, `★${h.upgradePoints} · 반나절`)}
      ${this.act(g, 'rest', '☕ 휴식', false, '💪+35 🧠+12 · 반나절')}
      ${this.act(g, 'sleep', '🛌 숙면', false, '💪+70 🧠+40 · 1일')}
      ${this.act(g, 'train', '🪖 병사 훈련', false, `숙련 +${COLONY.profXpTrain} · 💪15 · 1일`)}
      <div class="note">단계 4: 전사 / 지휘관 진로와 영웅 영입이 들어올 자리</div>
    </section>`;
  }
}
