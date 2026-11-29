// 게임 전체 흐름(상태 머신)과 메인 루프.
//   title → briefing → prep(7일) → battle → result → briefing(다음 스테이지) ...
import { calendarLabel, monthOf, monthRange } from './calendar';
import { COLONY, Colony, ROLE_DEFS } from './colony';
import { CROPS, CROP_IDS, FARM, Farm, MEALS, MEAL_IDS } from './farm';
import type { CropId, FarmReport, MealId } from './farm';
import type { RoleId } from './colony';
import { AIR, WORLD_W, clamp, computeLayout, layout } from './config';
import { BALLISTA, BARRICADE, CANNON, ENEMY_DEFS, OBSTACLE_DEFS, THORNS, stageCounts } from './defs';
import { HAPTIC, setKeepAwake, vibrate } from './device';
import { Hero, Wall, rollUpgrades } from './hero';
import { InputManager } from './input';
import { PREP_ACTIONS, PrepPhase, costText } from './prep';
import type { PrepAction, PrepId } from './prep';
import { Renderer } from './render';
import { SCIENCE, Science } from './science';
import type { ScienceReport } from './science';
import { clearSession, readSave, readSession, writeSave, writeSession } from './save';
import type { SaveData, SessionData } from './save';
import { SENSITIVITIES, loadSettings, saveSettings, settings } from './settings';
import { UI } from './ui';
import { FortressView } from './ui/fortress';
import type { PrepTab } from './prep';
import { World } from './world';
import type { WorldEvent } from './world';

export type GameState = 'title' | 'briefing' | 'prep' | 'battle' | 'result';

const KEY_SPEED = 320; // 키보드 조준 속도 (월드 단위/초)
const AUTOSAVE_INTERVAL = 4; // 준비·전투 중 자동 저장 간격(초)
const BATTERY_FRAME_MS = 1000 / 30 - 2; // 배터리 절약 모드: 약 30fps

export class Game {
  state: GameState = 'title';
  stage = 1;
  readonly hero = new Hero();
  readonly wall = new Wall();
  readonly world = new World(this.hero, this.wall);
  readonly prep = new PrepPhase();
  readonly colony = new Colony();
  readonly farm = new Farm();
  readonly science = new Science();
  /** 브리핑/준비 단계에서 보여줄 다음 스테이지 적 수 */
  readonly upcoming = [0, 0, 0, 0];
  readonly input: InputManager;
  readonly renderer: Renderer;
  readonly ui: UI;
  readonly fortress: FortressView;
  aimX = WORLD_W / 2;
  aimY = 300;
  clock = 0;
  fps = 60;

  private crossX = WORLD_W / 2;
  private crossY = 300;
  private paused = false;
  private last = 0;
  private fpsTime = 0;
  private fpsFrames = 0;
  private autosaveTimer = AUTOSAVE_INTERVAL;
  /** 설정 화면을 닫을 때 돌아갈 화면 */
  private settingsBack: () => void = () => {};

  constructor() {
    loadSettings();
    const canvas = document.getElementById('game') as HTMLCanvasElement;
    this.renderer = new Renderer(canvas);
    this.input = new InputManager(canvas);
    this.ui = new UI({
      onSkill: (i) => this.useSkill(i),
      onPlace: (what) => this.placeBarAction(what),
      onPause: () => this.togglePause(),
    });
    this.fortress = new FortressView((act, arg) => this.fortressAct(act, arg));
    this.world.onEvent = (e) => this.onWorldEvent(e);
    window.addEventListener('resize', () => this.resize());
    // 안드로이드는 백그라운드 앱을 예고 없이 종료할 수 있다 → 숨겨지는 순간 저장
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      this.saveSession();
      if (!this.paused && !this.ui.modalOpen && (this.state === 'battle' || this.state === 'prep')) this.togglePause();
    });
    window.addEventListener('pagehide', () => this.saveSession());
    this.resize();
    this.showTitle();
    requestAnimationFrame((t) => {
      this.last = t;
      requestAnimationFrame(this.frame);
    });
  }

  private resize(): void {
    const app = document.getElementById('app')!;
    computeLayout(app.clientWidth, app.clientHeight, this.ui.bottom.offsetHeight);
    this.renderer.resize();
    this.world.grid.resize(WORLD_W, layout.worldH);
    this.world.relayout();
    this.clampCross();
  }

  // ───────── 메인 루프 ─────────
  private readonly frame = (now: number): void => {
    if (settings.batterySaver && now - this.last < BATTERY_FRAME_MS) {
      requestAnimationFrame(this.frame);
      return;
    }
    const raw = Math.max(0, (now - this.last) / 1000);
    const dt = Math.min(0.05, raw); // 탭 전환 등으로 프레임이 크게 밀려도 시뮬레이션이 튀지 않게
    this.last = now;
    this.fpsFrames++;
    this.fpsTime += raw;
    if (this.fpsTime >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime);
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }
    if (this.input.takePause()) this.togglePause();

    if (!this.ui.modalOpen && this.state === 'battle') this.updateBattle(dt);
    else if (!this.ui.modalOpen && this.state === 'prep') this.updatePrep(dt);
    else this.input.clearFrame();

    // 요새 화면이 전장을 가리고 있으면 그리지 않는다 (준비 단계 배터리 절약)
    if (!this.fortress.visible) this.renderer.draw(this);
    if (this.state === 'battle') this.ui.updateSkills(this.hero);
    requestAnimationFrame(this.frame);
  };

  private clampCross(): void {
    this.crossX = clamp(this.crossX, 6, WORLD_W - 6);
    this.crossY = clamp(this.crossY, layout.fieldTop + 6, layout.wallY - 12);
  }

  private updateBattle(dt: number): void {
    this.clock += dt;
    const inp = this.input;
    this.crossX += inp.dragX * settings.sensitivity + inp.axisX() * KEY_SPEED * dt;
    this.crossY += inp.dragY * settings.sensitivity + inp.axisY() * KEY_SPEED * dt;
    inp.resetDrag();
    inp.takeTap();
    this.clampCross();

    // 정신력이 낮으면 실제 조준점이 흔들린다 (화면의 조준경도 같이 흔들림)
    const j = this.hero.hallucination * 26;
    const t = this.clock;
    this.aimX = clamp(this.crossX + j * (Math.sin(t * 2.3) + 0.6 * Math.sin(t * 5.7)), 0, WORLD_W);
    this.aimY = clamp(this.crossY + j * (Math.cos(t * 1.9) + 0.6 * Math.sin(t * 4.3)), layout.fieldTop, layout.wallY - 4);
    this.world.aimX = this.aimX;
    this.world.aimY = this.aimY;

    const key = inp.takeSkillKey();
    if (key >= 0) this.useSkill(key);

    const r = this.world.update(dt);
    if (r) this.endBattle(r === 'win');
    else this.tickAutosave(dt);
  }

  private useSkill(i: number): void {
    if (this.state !== 'battle' || this.ui.modalOpen) return;
    const msg = this.world.fireSkill(i, this.aimX, this.aimY);
    if (msg) this.ui.toast(msg, 1200);
  }

  private onWorldEvent(e: WorldEvent): void {
    switch (e) {
      case 'levelUp':
        this.ui.toast('⭐ 레벨 업! 준비 단계에서 스킬 강화 가능');
        vibrate(HAPTIC.levelUp);
        break;
      case 'wallHit':
        vibrate(HAPTIC.wallHit);
        break;
      case 'barricadeLost':
        vibrate(HAPTIC.barricadeLost);
        break;
      case 'turretLost':
        this.ui.toast('💥 포탑이 파괴됐다!');
        vibrate(HAPTIC.turretLost);
        break;
      case 'bossSpawn':
        this.ui.toast('🐉 드래곤이 나타났다!', 2500);
        vibrate(HAPTIC.bossSpawn);
        break;
      case 'bossKill':
        this.ui.toast('🐉 드래곤 처치!', 2500);
        vibrate(HAPTIC.bossKill);
        break;
    }
  }

  // ───────── 화면 흐름 ─────────
  private showTitle(): void {
    this.state = 'title';
    this.paused = false;
    setKeepAwake(false);
    this.world.clearTransient();
    this.ui.showBar('none');
    this.fortress.show(false);
    const session = readSession();
    const save = readSave();
    let cont = '';
    if (session) {
      const where = session.phase === 'battle' ? '전투 중' : `준비 중 · ${Math.ceil(session.prep.daysLeft)}일 남음`;
      cont = `<button class="mbtn primary" data-act="continue">이어하기 (STAGE ${session.stage} · ${where})</button>`;
    } else if (save) {
      cont = `<button class="mbtn primary" data-act="continue">이어하기 (STAGE ${save.stage})</button>`;
    }
    this.ui.showModal(
      `<h1>🏰 wallHero</h1>
      <p class="center">성벽 위의 영웅이 되어 몰려오는 적을 막아내세요.</p>
      <ul class="howto">
        <li><b>준비 단계</b> 요새 화면에서 7일 동안 방어·인원·농사·주인공을 돌봐요. 행동할 때만 시간이 흘러요.</li>
        <li><b>전투</b> 화면을 스와이프하면 조준경이 움직이고, 아래 스킬 버튼으로 조준경에 발사해요. <small>(PC: 방향키·WASD + 숫자 1~6)</small></li>
        <li><b>공중 유닛</b>은 장애물을 무시하고, 땅에 닿는 공격(화염방사기·화염구·독늪)에 맞지 않아요.</li>
        <li><b>정신력</b>이 떨어지면 헛것이 보이고 조준이 흔들려요.</li>
      </ul>
      ${cont}
      <button class="mbtn${cont ? '' : ' primary'}" data-act="new">새 게임</button>
      <button class="mbtn" data-act="settings">⚙️ 설정</button>`,
      {
        continue: () => {
          if (session) this.resumeSession(session);
          else {
            this.loadGame();
            this.showBriefing();
          }
        },
        new: () => {
          if (cont) this.confirmNewGame();
          else this.newGame();
        },
        settings: () => this.openSettings(() => this.showTitle()),
      },
    );
  }

  private confirmNewGame(): void {
    this.ui.showModal(
      `<h2>새 게임</h2>
      <p>지금까지의 진행이 지워져요. 새로 시작할까요?</p>
      <button class="mbtn primary" data-act="yes">새로 시작</button>
      <button class="mbtn" data-act="no">취소</button>`,
      { yes: () => this.newGame(), no: () => this.showTitle() },
    );
  }

  private newGame(): void {
    clearSession();
    this.hero.reset();
    this.wall.reset();
    this.colony.reset();
    this.farm.reset();
    this.science.reset();
    this.world.restore([], []);
    this.stage = 1;
    this.colony.scout(1, true); // 첫 정찰은 반드시 성공
    this.saveGame();
    this.showBriefing();
  }

  /** 요새 전체 인구 (주민 + 공병 + 정찰병 + 농부 + 과학자) */
  get population(): number {
    return this.colony.population + this.farm.farmers + this.science.scientists;
  }

  /** 매달 밥을 먹는 사람 (인구 + 숨은 병사) */
  get eaters(): number {
    return this.population + this.colony.soldierEaters(this.world.turrets.length);
  }

  /** 지금 창고로 몇 달 버티는지 (HUD 표시용) */
  get foodMonths(): number {
    return this.farm.monthsOfFood(this.eaters);
  }

  /** 정찰로 알아낸 정보. 정찰 기록이 없으면(옛 저장 등) 전부 아는 것으로 본다. */
  intelKnows(kind: number, what: 'kind' | 'count'): boolean {
    const i = this.colony.intel;
    if (!i || i.stage !== this.stage) return true;
    return what === 'kind' ? i.kindKnown[kind] : i.countKnown[kind];
  }

  private showBriefing(): void {
    this.state = 'briefing';
    this.world.clearTransient();
    this.ui.showBar('none');
    this.fortress.show(false);
    stageCounts(this.stage, this.upcoming);
    this.ui.showModal(
      `${this.briefingHtml()}<button class="mbtn primary" data-act="prep">게임 준비 (7일)</button>`,
      { prep: () => this.startPrep() },
    );
  }

  /** 정찰 보고 본문. 브리핑 모달과 요새 화면의 정찰 시트가 같이 쓴다. */
  private briefingHtml(): string {
    let rows = '';
    let hasAir = false;
    this.upcoming.forEach((c, kind) => {
      if (c <= 0) return;
      const d = ENEMY_DEFS[kind];
      const air = d.layer === AIR;
      const knowKind = this.intelKnows(kind, 'kind');
      const count = this.intelKnows(kind, 'count') ? String(c) : '???';
      if (knowKind) {
        hasAir ||= air;
        rows += `<div class="enemy-row"><span class="shape ${air ? 'air' : 'ground'}" style="background:${d.color}"></span>
          <div><b>${d.name}</b> ×${count} <span class="tag ${air ? 'air' : ''}">${air ? '공중' : '지상'}</span><br><small>${d.note}</small></div></div>`;
      } else {
        rows += `<div class="enemy-row unknown"><span class="shape ground" style="background:#555"></span>
          <div><b>???</b> ×${count} <span class="tag">???</span><br><small>정찰 정보가 소실됐어요</small></div></div>`;
      }
    });
    const airHint = hasAir
      ? '<p class="hint">⚠ 공중 유닛은 장애물을 무시하고 포탑부터 노려요. 화염 계열은 닿지 않으니 대공 포탑·화살·번개창·미사일로 대비하세요.</p>'
      : '';
    return `<h2>STAGE ${this.stage} 정찰 보고</h2>
      <p class="muted">${calendarLabel(this.stage)} · ${this.scoutSummary()}</p>
      ${rows}${airHint}
      <p class="muted">성벽 ${Math.ceil(this.wall.hp)}/${this.wall.maxHp} · 💰 ${this.hero.gold} · ★${this.hero.upgradePoints}<br>
      👥 ${this.population}명 · 🍞 식량 ${this.foodMonths.toFixed(1)}달치 · 📣 평판 ${Math.round(this.colony.reputation)}</p>`;
  }

  private scoutSummary(): string {
    const i = this.colony.intel;
    if (!i || i.stage !== this.stage) return '다음 적이 성벽으로 다가오고 있어요.';
    if (i.sent === 0) return '🔭 정찰병이 없어 아무것도 알아내지 못했어요.';
    if (i.lost === 0) return `🔭 정찰병 ${i.sent}명 모두 무사히 돌아왔어요.`;
    if (i.lost === i.sent) return `🔭 정찰병 ${i.sent}명 전원 돌아오지 못했어요…`;
    return `🔭 정찰병 ${i.sent}명 중 ${i.lost}명이 돌아오지 못했어요.`;
  }

  private enterPrepView(): void {
    this.state = 'prep';
    this.prep.placing = null;
    this.ui.showBar('none');
    this.aimX = WORLD_W / 2;
    this.aimY = layout.fieldTop + 100;
    this.fortress.show(true);
    this.refreshFortress();
    setKeepAwake(true);
  }

  private enterBattleView(): void {
    this.state = 'battle';
    this.prep.placing = null;
    this.fortress.show(false);
    this.ui.showBar('skills');
    this.ui.refreshSkillLabels(this.hero);
    this.crossX = WORLD_W / 2;
    this.crossY = layout.wallY * 0.5;
    setKeepAwake(true);
  }

  private startPrep(): void {
    this.prep.start(this.colony.laborPerMonth);
    this.ui.hideModal();
    this.fortress.tab = 'defense';
    this.enterPrepView();
    this.saveSession();
    this.ui.toast('적 도착까지 7일. 행동할 때만 시간이 흘러요');
  }

  private startBattle(): void {
    // 준비가 끝나는 순간 농부들이 이번 달 파종을 한다 (준비 중에 배치를 바꿀 수 있게)
    const planted = this.farm.plant(monthOf(this.stage));
    this.world.startBattle(this.stage);
    this.world.turretRateMul = this.colony.turretRateMul;
    this.enterBattleView();
    this.saveSession();
    const sow = planted.length ? ` · 🌱 ${planted.map((c) => CROPS[c].name).join('·')} 파종` : '';
    this.ui.toast(`⚔️ STAGE ${this.stage} 전투 시작!${sow}`);
  }

  /** 앱을 닫았다 켰을 때: 저장된 준비/전투 상태로 복귀하고 일시정지 화면부터 보여준다 */
  private resumeSession(s: SessionData): void {
    this.ui.hideModal();
    this.applySave(s);
    stageCounts(this.stage, this.upcoming);
    this.prep.fromData(s.prep);
    if (s.phase === 'battle' && s.battle) {
      this.world.startBattle(this.stage);
      this.world.restoreBattle(s.battle);
      this.world.turretRateMul = this.colony.turretRateMul;
      this.enterBattleView();
    } else {
      this.enterPrepView();
    }
    this.togglePause();
  }

  private scienceReportHtml(r: ScienceReport): string {
    if (!this.science.library) return '';
    if (r.unpaid) return '<p class="bad">📜 서고 유지비를 못 내서 이번 달 연구가 멈췄어요</p>';
    const spec = r.specimensUsed ? ` + 표본 ${r.specimensUsed}개 ${r.fromSpecimens}` : '';
    return `<p class="muted">📜 과학 +${r.gained}${spec} → 🔬${this.science.points} · 유지비 ${r.upkeep}G</p>`;
  }

  private endBattle(win: boolean): void {
    this.state = 'result';
    setKeepAwake(false);
    clearSession();
    const w = this.world;
    if (win) {
      vibrate(HAPTIC.win);
      const bonus = 20 + this.stage * 10;
      const c = this.colony;
      const moraleStart = Math.round(c.morale);
      const repStart = Math.round(c.reputation);
      // 1) 농사와 식사
      const fr = this.farm.endMonth(monthOf(this.stage), this.eaters);
      const lose = fr.sickDeaths + fr.leavers;
      this.science.remove(lose - c.removePeople(lose)); // 과학자는 마지막에 떠난다
      this.hero.stamina = Math.max(0, Math.min(this.hero.maxStamina, this.hero.stamina + fr.stamina));
      this.hero.sanity = Math.max(0, Math.min(this.hero.maxSanity, this.hero.sanity + fr.sanity));
      // 2) 사람들: 사기·평판·수입·합류
      const idleFarmers = CROP_IDS.reduce((s, k) => s + (this.farm.fields[k] ? 0 : this.farm.assign[k]), 0);
      const month = c.endMonth({
        goldEarned: w.goldEarned,
        kinds: w.stageKinds,
        wallRatio: this.wall.hp / this.wall.maxHp,
        turretsLost: w.turretsLost,
        moraleFromFood: fr.morale,
        repFromFood: fr.rep,
        idleWorkers: c.idle + idleFarmers,
        nextMonth: monthOf(this.stage + 1),
      });
      this.hero.gold += bonus + month.income;
      // 3) 과학: 서고 유지비를 내면 과학이 쌓인다
      const sr = this.science.endMonth(monthOf(this.stage), this.hero.gold);
      this.hero.gold -= sr.upkeep;
      // 4) 정찰병은 승리 직후 다음 달 적을 살피러 떠난다
      const intel = c.scout(this.stage + 1);
      const scoutLine =
        intel.sent === 0
          ? '🔭 정찰병이 없어 다음 달 적 정보가 없어요'
          : `🔭 정찰병 ${intel.sent}명 출발${intel.lost ? ` → <b>${intel.lost}명 실종</b>` : ' → 전원 귀환'}`;
      const people =
        (month.arrivals > 0 ? `🏠 ${month.arrivals}명 합류` : month.arrivals < 0 ? `🏚️ <b>${-month.arrivals}명이 요새를 떠났어요</b>` : '🏠 새로 온 사람 없음') +
        (month.refugees ? ` · 🧳 <b>겨울을 넘긴 난민 ${month.refugees}명 도착</b>` : '');
      const html = `<h2>STAGE ${this.stage} 클리어!</h2>
        <p>처치 ${w.kills} · 최고 콤보 ${w.bestCombo}<br>골드 ${w.goldEarned} + 보너스 ${bonus} + 잡일 수입 ${month.income}<br>
        레벨 업 ${w.levelsGained}회 → 강화 포인트 ★${this.hero.upgradePoints}</p>
        ${this.farmReportHtml(fr)}
        ${this.scienceReportHtml(sr)}
        <p class="muted">🪖 사기 ${moraleStart} → ${Math.round(c.morale)}${w.turretsLost ? ` (포탑 ${w.turretsLost}개 잃음)` : ''} · 📣 평판 ${repStart} → ${Math.round(c.reputation)}<br>
        ${people} · 👥 ${this.population}명<br>
        💰 회수 가능한 전리품 ${month.lootGold}G · ${scoutLine}</p>
        <button class="mbtn primary" data-act="next">다음 스테이지</button>`;
      this.stage++;
      w.clearTransient();
      this.saveGame();
      this.ui.showModal(html, { next: () => this.showBriefing() });
    } else {
      vibrate(HAPTIC.lose);
      this.ui.showModal(
        `<h2>성벽 붕괴…</h2>
        <p>STAGE ${this.stage}에서 패배했어요. (처치 ${w.kills})</p>
        <button class="mbtn primary" data-act="retry">이 스테이지 다시 도전</button>
        <button class="mbtn" data-act="title">타이틀로</button>`,
        {
          retry: () => {
            this.loadGame();
            this.showBriefing();
          },
          title: () => this.showTitle(),
        },
      );
    }
  }

  private farmReportHtml(fr: FarmReport): string {
    const harvest = Object.entries(fr.harvest)
      .map(([k, v]) => `${CROPS[k as CropId].icon} ${CROPS[k as CropId].name} +${v}`)
      .join(' · ');
    const meal = fr.shortage ? '<b>❗ 굶주림</b>' : `${MEALS[this.farm.meal].icon} ${MEALS[this.farm.meal].name}`;
    const stamina = fr.stamina ? ` · 💪 ${fr.stamina > 0 ? '+' : ''}${fr.stamina}` : '';
    const lines = [
      harvest ? `🌾 수확: ${harvest}` : '',
      `🍽️ 식사 ${meal} (${fr.need}명분)${fr.diverse ? ' · 다양한 식단 😊' : ''}${stamina}`,
      ...fr.events.map((e) => `${e.icon} ${e.text}`),
    ].filter(Boolean);
    return `<p class="farm-report">${lines.join('<br>')}</p>`;
  }

  private togglePause(): void {
    if (this.paused) {
      this.paused = false;
      this.ui.hideModal();
      return;
    }
    if (this.ui.modalOpen || (this.state !== 'battle' && this.state !== 'prep')) return;
    this.paused = true;
    this.saveSession();
    this.showPauseModal();
  }

  private showPauseModal(): void {
    const where = this.state === 'battle' ? '전투' : '준비';
    this.ui.showModal(
      `<h2>일시정지</h2>
      <p class="muted">STAGE ${this.stage} · ${calendarLabel(this.stage)} · ${where} 중<br>진행 상황은 자동 저장돼요</p>
      <button class="mbtn primary" data-act="resume">계속하기</button>
      <button class="mbtn" data-act="settings">⚙️ 설정</button>
      <button class="mbtn" data-act="title">타이틀로</button>`,
      {
        resume: () => this.togglePause(),
        settings: () => this.openSettings(() => this.showPauseModal()),
        title: () => {
          this.saveSession();
          this.showTitle();
        },
      },
    );
  }

  // ───────── 설정 ─────────
  private openSettings(back: () => void): void {
    this.settingsBack = back;
    const on = (v: boolean): string => (v ? 'primary' : '');
    const sens = SENSITIVITIES.map(
      (s, i) => `<button class="seg ${settings.sensitivity === s ? 'on' : ''}" data-act="sens${i}">${s}</button>`,
    ).join('');
    const vibSupported = typeof navigator.vibrate === 'function';
    const acts: Record<string, () => void> = {
      vib: () => this.toggleSetting('vibration'),
      bat: () => this.toggleSetting('batterySaver'),
      awake: () => this.toggleSetting('keepAwake'),
      preview: () => this.toggleSetting('rangePreview'),
      back: () => this.settingsBack(),
    };
    SENSITIVITIES.forEach((s, i) => {
      acts[`sens${i}`] = () => {
        settings.sensitivity = s;
        saveSettings();
        this.openSettings(this.settingsBack);
      };
    });
    this.ui.showModal(
      `<h2>⚙️ 설정</h2>
      <p class="label">조준 감도 <small>(스와이프 대비 조준경 이동)</small></p>
      <div class="segs">${sens}</div>
      <button class="mbtn ${on(settings.vibration)}" data-act="vib">📳 진동 ${settings.vibration ? 'ON' : 'OFF'}${vibSupported ? '' : ' <small>(이 기기는 미지원)</small>'}</button>
      <button class="mbtn ${on(settings.rangePreview)}" data-act="preview">🎯 스킬 범위 미리보기 ${settings.rangePreview ? 'ON' : 'OFF'}</button>
      <button class="mbtn ${on(settings.keepAwake)}" data-act="awake">☀️ 화면 꺼짐 방지 ${settings.keepAwake ? 'ON' : 'OFF'}</button>
      <button class="mbtn ${on(settings.batterySaver)}" data-act="bat">🔋 배터리 절약 (30fps) ${settings.batterySaver ? 'ON' : 'OFF'}</button>
      <button class="mbtn" data-act="back">닫기</button>`,
      acts,
    );
  }

  private toggleSetting(key: 'vibration' | 'batterySaver' | 'keepAwake' | 'rangePreview'): void {
    settings[key] = !settings[key];
    saveSettings();
    if (key === 'vibration' && settings.vibration) vibrate(HAPTIC.levelUp);
    if (key === 'keepAwake') setKeepAwake(this.state === 'prep' || this.state === 'battle');
    this.openSettings(this.settingsBack);
  }

  // ───────── 준비 단계 (요새 화면) ─────────
  private updatePrep(dt: number): void {
    this.clock += dt;
    this.input.resetDrag();
    this.input.takeSkillKey();
    if (this.input.takeTap() && this.prep.placing !== null) this.tryPlace(this.input.tapX, this.input.tapY);
    // 시간은 행동할 때만 흐른다. 7일을 다 쓰면 (강화 선택 창이 닫힌 뒤) 전투 시작.
    if (this.prep.timeUp) {
      this.ui.toast('적이 도착했다!');
      this.startBattle();
      return;
    }
    this.tickAutosave(dt);
  }

  /** 요새 화면(또는 배치 중이면 배치 바)을 다시 그린다. 무언가 바뀔 때마다 부른다. */
  private refreshFortress(): void {
    if (this.state !== 'prep') return;
    if (this.prep.placing !== null) this.refreshPlaceBar();
    else this.fortress.render(this);
  }

  /** 요새 화면의 버튼들 (ui/fortress.ts의 data-act / data-arg) */
  private fortressAct(act: string, arg: string): void {
    if (this.state !== 'prep' || this.ui.modalOpen) return;
    switch (act) {
      case 'tab':
        this.fortress.tab = arg as PrepTab;
        break;
      case 'do':
        return this.prepAction(arg as PrepId);
      case 'start':
        return this.startBattle();
      case 'place':
        return this.enterPlacement(BARRICADE);
      case 'pause':
        return this.togglePause();
      case 'settings':
        return this.openSettings(() => this.ui.hideModal());
      case 'intel':
        return this.ui.showSheet(`${this.briefingHtml()}<button class="mbtn" data-act="close">닫기</button>`);
      case 'info':
        return this.openInfo(arg);
      case 'role': {
        const [role, d] = arg.split(':');
        return this.assignRole(role as RoleId, Number(d));
      }
      case 'sci':
        return this.assignScientist(Number(arg.split(':')[1]));
      case 'farmer': {
        const [crop, d] = arg.split(':');
        return this.assignFarmer(crop as CropId, Number(d));
      }
      case 'meal':
        this.farm.meal = arg as MealId;
        this.saveSession();
        break;
    }
    this.refreshFortress();
  }

  // ───────── 장애물 배치 (전장 보기) ─────────
  private enterPlacement(kind: number): void {
    this.prep.placing = kind;
    this.fortress.show(false);
    this.ui.showBar('place');
    this.refreshPlaceBar();
    this.ui.toast('노란 영역을 탭해서 설치 · 끝나면 ✅ 완료');
  }

  private placeBarAction(what: string): void {
    if (this.state !== 'prep' || this.ui.modalOpen) return;
    if (what === 'done') {
      this.prep.placing = null;
      this.ui.showBar('none');
      this.fortress.show(true);
      this.refreshFortress();
      return;
    }
    this.prep.placing = what === 'barricade' ? BARRICADE : THORNS;
    this.refreshPlaceBar();
  }

  private refreshPlaceBar(): void {
    const sub = (kind: number, id: PrepId): string =>
      `${this.world.obstacleCount(kind)}/${OBSTACLE_DEFS[kind].max} · ${costText(PREP_ACTIONS[id])}`;
    this.ui.updatePlaceBar(this.prep.placing, {
      barricade: sub(BARRICADE, 'barricade'),
      thorns: sub(THORNS, 'thorns'),
      done: `🔨${this.prep.labor} · 💰${this.hero.gold}`,
    });
  }

  private tryPlace(x: number, y: number): void {
    const kind = this.prep.placing;
    if (kind === null) return;
    if (x < 10 || x > WORLD_W - 10 || y < layout.buildMinY || y > layout.buildMaxY) {
      this.ui.toast('노란 영역 안에 설치하세요');
      return;
    }
    const id: PrepId = kind === BARRICADE ? 'barricade' : 'thorns';
    const err = this.actionBlock(id);
    if (err) {
      this.ui.toast(err);
      return;
    }
    const r = OBSTACLE_DEFS[kind].radius;
    for (const o of this.world.obstacles) {
      if (o.kind === kind && Math.hypot(o.x - x, o.y - y) < (o.radius + r) * 0.7) {
        this.ui.toast('너무 가까워요');
        return;
      }
    }
    this.world.addObstacle(kind, x, y);
    vibrate(HAPTIC.light);
    this.pay(PREP_ACTIONS[id]);
    this.refreshPlaceBar();
    this.saveSession();
  }

  // ───────── 비용과 행동 ─────────
  /** 행동의 실제 비용. 서고는 레벨마다 비용이 다르다. */
  costOf(id: PrepId): PrepAction {
    const a = PREP_ACTIONS[id];
    if (id !== 'library') return a;
    const c = this.science.nextCost ?? SCIENCE.libraryCost[SCIENCE.maxLibraryLevel - 1];
    return { ...a, gold: c.gold, labor: c.labor };
  }

  private cantAfford(a: PrepAction): string | null {
    if (this.hero.gold < a.gold) return '골드가 부족해요';
    if (this.hero.stamina < a.stamina) return '스태미나가 부족해요 (휴식 필요)';
    if (this.prep.labor < a.labor) {
      return this.colony.roles.engineer.count === 0 && this.prep.laborMax === 0
        ? '공병이 없어요 (👥 인원 탭에서 배치)'
        : `공병 노동력이 부족해요 (🔨${this.prep.labor} 남음)`;
    }
    return null;
  }

  private pay(a: PrepAction): void {
    this.hero.gold -= a.gold;
    this.hero.stamina -= a.stamina;
    this.prep.spend(a.days, this.hero);
    if (a.labor > 0) {
      this.prep.spendLabor(a.labor);
      this.roleLevelToast('engineer', this.colony.addXp('engineer', a.labor));
    }
  }

  private roleLevelToast(role: RoleId, ups: number): void {
    if (ups <= 0) return;
    const d = ROLE_DEFS[role];
    this.ui.toast(`${d.icon} ${d.name} Lv${this.colony.roles[role].level}!`);
    vibrate(HAPTIC.levelUp);
  }

  /** 행동을 못 하는 이유 (없으면 null). 요새 화면이 버튼을 흐리게 할 때도 쓴다. */
  actionBlock(id: PrepId): string | null {
    const a = this.costOf(id);
    switch (id) {
      case 'barricade':
      case 'thorns': {
        const kind = id === 'barricade' ? BARRICADE : THORNS;
        if (this.world.obstacleCount(kind) >= OBSTACLE_DEFS[kind].max) return `${OBSTACLE_DEFS[kind].name}는 최대 ${OBSTACLE_DEFS[kind].max}개까지`;
        return this.cantAfford(a);
      }
      case 'cannon':
      case 'ballista':
        if (this.world.freeSlots() <= 0) return '성벽에 포탑 자리가 없어요';
        return this.cantAfford(a);
      case 'repair':
        if (!this.world.needsRepair()) return '수리할 곳이 없어요';
        return this.cantAfford(a);
      case 'loot':
        if (this.prep.lootDone) return '이번 달 전리품은 이미 회수했어요';
        if (this.colony.lootGold <= 0) return '회수할 전리품이 없어요';
        return this.cantAfford(a);
      case 'upgrade':
        if (this.hero.upgradePoints <= 0) return '강화 포인트가 없어요 (전투에서 경험치를 모으세요)';
        return null;
      case 'rest':
      case 'sleep':
        if (this.hero.stamina >= this.hero.maxStamina && this.hero.sanity >= this.hero.maxSanity) return '이미 충분히 쉬었어요';
        return null;
      case 'library':
        if (!this.science.nextCost) return '서고가 이미 최고 레벨이에요';
        return this.cantAfford(a);
      case 'train':
        if (this.colony.profLevel >= COLONY.maxProfLevel) return '병사 숙련도가 최고 수준이에요';
        return this.cantAfford(a);
    }
  }

  private prepAction(id: PrepId): void {
    if (this.state !== 'prep' || this.ui.modalOpen) return;
    if (id === 'barricade' || id === 'thorns') return this.enterPlacement(id === 'barricade' ? BARRICADE : THORNS);
    const err = this.actionBlock(id);
    if (err) {
      this.ui.toast(err);
      return;
    }
    const a = this.costOf(id);
    const h = this.hero;
    switch (id) {
      case 'cannon':
      case 'ballista':
        this.world.addTurret(id === 'cannon' ? CANNON : BALLISTA);
        this.pay(a);
        this.ui.toast(`${a.name} 설치 완료`);
        break;
      case 'repair':
        this.world.repairAll();
        this.pay(a);
        this.ui.toast('🧱 성벽·포탑·바리케이드 수리 완료');
        break;
      case 'rest':
        h.restore(35, 12);
        this.pay(a);
        this.ui.toast('☕ 잠깐 쉬었다');
        break;
      case 'sleep':
        h.restore(70, 40);
        this.pay(a);
        this.ui.toast('🛌 푹 잤다');
        break;
      case 'upgrade':
        this.openUpgrade(); // 비용은 선택을 확정할 때 낸다 (선택 중에 앱이 꺼져도 포인트를 잃지 않게)
        break;
      case 'train':
        this.colony.train();
        this.pay(a);
        this.ui.toast(`🪖 병사 훈련 완료 (숙련 Lv${this.colony.profLevel})`);
        break;
      case 'loot':
        this.collectLoot(a);
        break;
      case 'library':
        this.pay(a);
        this.science.build();
        this.ui.toast(this.science.library === 1 ? '📜 서고 완공! 과학자를 배치하세요' : `📜 서고 Lv${this.science.library}`);
        vibrate(HAPTIC.levelUp);
        break;
    }
    this.refreshFortress();
    this.saveSession();
  }

  private openUpgrade(): void {
    const opts = rollUpgrades(this.hero, this.wall);
    const acts: Record<string, () => void> = {
      cancel: () => this.ui.hideModal(),
    };
    let html = '<h2>⭐ 스킬 강화</h2><p class="muted">하나를 선택하세요 (반나절 · ★1)</p>';
    opts.forEach((o, i) => {
      html += `<button class="mbtn upg" data-act="u${i}"><span class="ic">${o.icon}</span><span><b>${o.title}</b><br><small>${o.desc}</small></span></button>`;
      acts[`u${i}`] = () => {
        this.hero.upgradePoints--;
        this.pay(PREP_ACTIONS.upgrade);
        o.apply();
        this.ui.hideModal();
        this.ui.toast(`${o.icon} ${o.title}!`);
        vibrate(HAPTIC.levelUp);
        this.refreshFortress();
        this.saveSession();
      };
    });
    html += '<button class="mbtn" data-act="cancel">나중에</button>';
    this.ui.showModal(html, acts);
  }

  /** 전리품 회수: 일정 확률로 완전히 죽지 않은 몬스터의 기습 (D28) */
  private collectLoot(a: PrepAction): void {
    const c = this.colony;
    const res = c.collectLoot(a.labor);
    this.prep.lootDone = true;
    this.prep.spendLabor(a.labor);
    this.hero.gold += res.gold;
    const enemy = ENEMY_DEFS[res.kind].name;
    const nSpec = this.science.addSpecimen(res.kind, res.ambush);
    const specLine = `<p class="muted">🧪 ${enemy} 표본 ${nSpec}개 확보${this.science.library ? ' (과학자가 이번 달 말에 연구)' : ' (서고를 지으면 연구할 수 있어요)'}</p>`;
    let body: string;
    if (!res.ambush) {
      body = `<p>공병들이 쓰러진 적들 사이에서 쓸 만한 것을 모았어요.</p><p><b>💰 +${res.gold}G</b></p>`;
      vibrate(HAPTIC.light);
    } else {
      vibrate(HAPTIC.turretLost);
      let hurt: string;
      if (res.death) {
        hurt = '공병 1명이 목숨을 잃었어요. (병사 사기 하락)';
      } else {
        this.prep.spendLabor(COLONY.injuryLabor);
        hurt = `공병 1명이 다쳤어요. (이번 달 노동력 🔨-${COLONY.injuryLabor})`;
      }
      body = `<p>⚠️ <b>기습!</b> 숨이 붙어 있던 ${enemy}이(가) 공병을 덮쳤어요.</p>
        <p>${hurt}<br>놀라서 절반만 챙겼어요. <b>💰 +${res.gold}G</b></p>
        <p class="muted">대신 살아 있던 놈이라 표본이 더 귀해요.</p>
        <p class="muted">공병 레벨이 오르면 기습 위험이 줄어요. (지금 ${Math.round(c.lootRiskChance * 100)}%)</p>`;
    }
    this.ui.showModal(`<h2>💰 전리품 회수</h2>${body}${specLine}<button class="mbtn primary" data-act="ok">확인</button>`, {
      ok: () => {
        this.ui.hideModal();
        this.roleLevelToast('engineer', res.levelUps);
        this.refreshFortress();
      },
    });
  }

  // ───────── 인원·농부 배치 (카드의 −/+) ─────────
  private assignRole(role: RoleId, delta: number): void {
    const c = this.colony;
    if (!c.canAssign(role, delta)) {
      this.ui.toast(delta > 0 ? '대기 중인 주민이 없어요' : '더 뺄 인원이 없어요');
      return;
    }
    if (role === 'engineer') {
      const per = c.laborPerEngineer;
      if (delta < 0 && this.prep.labor < per) {
        this.ui.toast('이미 일을 시킨 공병은 이번 달엔 뺄 수 없어요');
        return;
      }
      this.prep.adjustLabor(delta * per);
    }
    c.assign(role, delta);
    this.saveSession();
    this.refreshFortress();
  }

  private assignScientist(delta: number): void {
    const s = this.science;
    if (!s.library) return this.ui.toast('먼저 📜 서고를 지으세요');
    if (!s.canAssign(delta, this.colony.idle)) {
      return this.ui.toast(delta < 0 ? '더 뺄 과학자가 없어요' : this.colony.idle < delta ? '대기 중인 주민이 없어요' : `서고 Lv${s.library}는 과학자 ${s.seats}명까지`);
    }
    s.scientists += delta;
    this.colony.idle -= delta;
    this.saveSession();
    this.refreshFortress();
  }

  private assignFarmer(crop: CropId, delta: number): void {
    if (delta > 0 && this.colony.idle < delta) return this.ui.toast('대기 중인 주민이 없어요');
    if (delta < 0 && this.farm.assign[crop] < -delta) return this.ui.toast('더 뺄 농부가 없어요');
    this.farm.assign[crop] += delta;
    this.colony.idle -= delta;
    this.saveSession();
    this.refreshFortress();
  }

  // ───────── 상세 시트 (카드의 i) ─────────
  private openInfo(what: string): void {
    const c = this.colony;
    const f = this.farm;
    const pct = (v: number): string => `${Math.round(v * 100)}%`;
    const close = '<button class="mbtn" data-act="close">닫기</button>';
    let html: string;
    switch (what) {
      case 'wall':
        html = `<h2>🏰 성벽</h2>
          <p>무너지면 패배해요. 수리는 공병 노동력(🔨${PREP_ACTIONS.repair.labor})으로 성벽 +30%, 포탑·바리케이드는 완전히 고쳐요.</p>
          <p class="muted">지상 적은 성벽에 닿으면 공격하고, 공중 적은 포탑이 없으면 주인공 쪽 성벽을 공격해요.</p>`;
        break;
      case 'loot':
        html = `<h2>💰 전리품 회수</h2>
          <p>지난 전투에서 얻은 골드의 절반을 회수할 수 있어요. 한 달에 한 번, 🔨${PREP_ACTIONS.loot.labor}.</p>
          <p class="hint">⚠ 완전히 죽지 않은 몬스터가 공병을 덮칠 수 있어요 (지금 ${pct(c.lootRiskChance)}). 기습당하면 절반만 챙기고, 공병이 죽거나 다쳐요. 공병 레벨이 오르면 위험이 줄어요.</p>`;
        break;
      case 'engineer':
      case 'scout': {
        const r = c.roles[what];
        const d = ROLE_DEFS[what];
        const stats =
          what === 'engineer'
            ? `이번 달 노동력 <b>🔨${this.prep.labor} / ${this.prep.laborMax}</b> (1명당 ${c.laborPerEngineer}인일)<br>전리품 회수 기습 위험 <b>${pct(c.lootRiskChance)}</b>`
            : `정찰 중 사망 위험 <b>${pct(c.scoutDeathChance)}</b> (1명당)<br>정보 하나를 <b>${c.scoutRedundancy}명</b>이 나눠 들고 가요 (많을수록 정보가 덜 사라짐)<br><small>배치 변경은 다음 정찰(스테이지 클리어 직후)부터 반영</small>`;
        const xp = r.level >= COLONY.maxRoleLevel ? '최고 레벨' : `경험 ${r.xp}/${c.xpToNext(r.level)}`;
        html = `<h2>${d.icon} ${d.name} <small>${r.count}명 · Lv${r.level} · ${xp}</small></h2>
          <p class="muted">${d.work}</p><p>${stats}</p>
          <p class="muted">레벨은 일한 만큼 자동으로 올라요. 레벨이 오르면 위험이 줄고 효율이 올라요.</p>`;
        break;
      }
      case 'residents': {
        const next = c.arrivalsFor(c.reputation);
        const nextText = next > 0 ? `매달 ${next}명 합류` : next === 0 ? '새로 오는 사람 없음' : `<b>매달 ${-next}명 이탈</b>`;
        html = `<h2>👥 요새의 사람들 <small>${this.population}명</small></h2>
          <p>📣 평판 <b>${Math.round(c.reputation)}</b> → ${nextText}<br>
          <small>평판 ${COLONY.arrivals.filter((a) => a.n > 0).map((a) => `${a.rep}↑ ${a.n}명`).join(' · ')} · 20 미만이면 이탈</small></p>
          <p class="muted">북방이라 아무도 오고 싶어하지 않아요. 잘 먹이고(식사·다양한 식단) 사기를 높이면 평판이 올라요.<br>
          겨울을 넘기면(3월) 난민 ${COLONY.refugees}명이 찾아와요.<br>
          일이 없는 사람(대기 주민, 밭이 비어 있는 농부)은 잡일로 1명당 매달 ${COLONY.idleIncome}G를 벌어요.</p>`;
        break;
      }
      case 'soldiers': {
        const lvl = c.profLevel;
        const xp = lvl >= COLONY.maxProfLevel ? '최고 수준' : `${c.profXp % COLONY.profXpPerLevel}/${COLONY.profXpPerLevel}`;
        html = `<h2>🪖 병사 <small>포탑을 운용하는 사람들</small></h2>
          <p>사기 <b>${Math.round(c.morale)}</b> → 연사 ×${c.moraleMul.toFixed(2)}<br>
          숙련 <b>Lv${lvl}</b> (${xp}) → 연사 ×${c.profMul.toFixed(2)}<br>
          포탑 연사 속도 <b>×${c.turretRateMul.toFixed(2)}</b></p>
          <p class="muted">사기: 승리 +${COLONY.moraleWin} (성벽 80% 이상 지키면 +${COLONY.moraleCleanWin}), 포탑 파괴 ${COLONY.moraleTurretLost}, 인원 사망 ${COLONY.moraleDeath}, 북방의 혹독함 매달 ${COLONY.moraleDrift}, 식사<br>
          숙련: 전투마다 +${COLONY.profXpBattle}, 🧙 주인공 탭의 "병사 훈련" +${COLONY.profXpTrain}</p>`;
        break;
      }
      case 'storage': {
        const rows = CROP_IDS.map((k) => `${CROPS[k].icon} ${CROPS[k].name} ${Math.round(f.stock[k])} <small>(매달 ${pct(CROPS[k].spoil)} 썩음)</small>`).join('<br>');
        const meals = MEAL_IDS.map((id) => {
          const m = MEALS[id];
          return `${m.icon} ${m.name}: ×${m.mul}, 사기 ${m.morale >= 0 ? '+' : ''}${m.morale}, 💪 +${m.stamina}, 평판 ${m.rep >= 0 ? '+' : ''}${m.rep}`;
        }).join('<br>');
        html = `<h2>📦 창고와 식사 <small>먹는 사람 ${this.eaters}명 (병사 ${c.soldierEaters(this.world.turrets.length)} 포함)</small></h2>
          <p>${rows}</p><p>${meals}</p>
          <p class="muted">썩기 쉬운 것(감자→옥수수→밀→쌀)부터 먹되, 한 작물이 한 끼의 절반을 넘지 않게 섞어요.
          3종 이상 고루 먹으면 사기 +${FARM.diversity.morale}, 평판 +${FARM.diversity.rep}.
          모자라면 굶주림: 사기 ${FARM.shortage.morale}, 💪 ${FARM.shortage.stamina}, 평판 ${FARM.shortage.rep}, ${FARM.shortage.leave}명 이탈.</p>
          <p class="hint">❄️ 11월 말 첫서리 · 12~2월 농사 불가 · 봄 첫 수확 전 보릿고개에 대비해 가을에 밀·쌀을 비축하세요.</p>`;
        break;
      }
      case 'library': {
        const s = this.science;
        const rows = SCIENCE.libraryCost.map((c, i) => `Lv${i + 1}: ${c.gold}G · 🔨${c.labor} · 과학자 ${SCIENCE.seats[i + 1]}명 · 유지비 ${(i + 1) * SCIENCE.upkeepPerLevel}G`).join('<br>');
        html = `<h2>📜 서고 <small>${s.library ? `Lv${s.library}` : '아직 없음'}</small></h2>
          <p>요새의 기본 연구 건물이에요. 과학자를 두면 매달 과학(🔬)이 쌓여요.</p>
          <p class="muted">${rows}</p>
          <p class="hint">❄️ 겨울(12~2월)에는 난방비로 유지비가 2배예요. 유지비를 못 내면 그 달 연구가 멈춰요.</p>
          <p class="hint">🧪 전리품을 회수하면 몬스터 표본을 얻어요. 과학자가 있으면 달 말에 연구해서 과학으로 바꿔요. (좀비·고블린 ${SCIENCE.specimenValue[0]}, 가고일 ${SCIENCE.specimenValue[2]}, 드래곤 ${SCIENCE.specimenValue[3]})</p>
          <p class="muted">과학을 쓰는 연구(의학·농경·토목·천문기상)와 연구동 4종은 다음 업데이트(3a-2)에서 열려요.</p>`;
        break;
      }
      default: {
        if (!(CROP_IDS as string[]).includes(what)) return;
        const k = what as CropId;
        const d = CROPS[k];
        html = `<h2>${d.icon} ${d.name} <small>농사 Lv${f.level}</small></h2>
          <p class="muted">${d.fact}</p>
          <p>파종 <b>${monthRange(d.plant)}</b> · 자라는 기간 <b>${d.grow}달</b> · 농부 1명당 <b>${Math.round(d.yield * f.yieldMul)}</b><br>
          창고 <b>${Math.round(f.stock[k])}</b> · 매달 <b>${pct(d.spoil)}</b> 썩음</p>
          <p class="hint">⚠ ${d.disease}: ${d.risk}</p>
          <p class="muted">파종기에 농부가 배정돼 있으면 전투가 시작될 때 자동으로 심어요. 다 자라면 그 달이 끝날 때 거둬요.</p>`;
      }
    }
    this.ui.showSheet(html + close);
  }

  // ───────── 저장 ─────────
  private currentData(): Omit<SaveData, 'version'> {
    return {
      stage: this.stage,
      hero: this.hero.toData(),
      wall: { hp: this.wall.hp, maxHp: this.wall.maxHp },
      turrets: this.world.turrets.map((t) => ({ kind: t.kind, slot: t.slot, hp: t.hp })),
      obstacles: this.world.obstacles.map((o) => ({ kind: o.kind, x: o.x, dy: o.dy, hp: o.hp })),
      colony: this.colony.toData(),
      farm: this.farm.toData(),
      science: this.science.toData(),
    };
  }

  /** 체크포인트: 스테이지 시작 시점 (패배하면 여기로) */
  private saveGame(): void {
    writeSave(this.currentData());
  }

  /** 세션: 준비·전투 도중의 현재 상태 (앱을 다시 켜면 여기서 이어서) */
  private saveSession(): void {
    if (this.state !== 'prep' && this.state !== 'battle') return;
    writeSession({
      ...this.currentData(),
      phase: this.state,
      prep: this.prep.toData(),
      battle: this.state === 'battle' ? this.world.snapshot() : null,
      savedAt: Date.now(),
    });
    this.autosaveTimer = AUTOSAVE_INTERVAL;
  }

  private tickAutosave(dt: number): void {
    this.autosaveTimer -= dt;
    if (this.autosaveTimer <= 0) this.saveSession();
  }

  private applySave(d: SaveData): void {
    this.stage = d.stage;
    this.hero.fromData(d.hero);
    this.wall.hp = d.wall.hp;
    this.wall.maxHp = d.wall.maxHp;
    this.colony.fromData(d.colony);
    this.farm.fromData(d.farm);
    this.science.fromData(d.science);
    this.world.restore(d.turrets, d.obstacles);
  }

  private loadGame(): void {
    const d = readSave();
    if (!d) {
      this.newGame();
      return;
    }
    this.applySave(d);
  }
}
