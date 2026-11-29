// 게임 전체 흐름(상태 머신)과 메인 루프.
//   title → briefing → prep(7일) → battle → result → briefing(다음 스테이지) ...
import { calendarLabel } from './calendar';
import { COLONY, Colony, ROLE_DEFS } from './colony';
import type { RoleId } from './colony';
import { AIR, WORLD_W, clamp, computeLayout, layout } from './config';
import { BALLISTA, BARRICADE, CANNON, ENEMY_DEFS, OBSTACLE_DEFS, THORNS, stageCounts } from './defs';
import { HAPTIC, setKeepAwake, vibrate } from './device';
import { Hero, Wall, rollUpgrades } from './hero';
import { InputManager } from './input';
import { PREP_ACTIONS, PrepPhase } from './prep';
import type { PrepAction, PrepId } from './prep';
import { Renderer } from './render';
import { clearSession, readSave, readSession, writeSave, writeSession } from './save';
import type { SaveData, SessionData } from './save';
import { SENSITIVITIES, loadSettings, saveSettings, settings } from './settings';
import { UI } from './ui';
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
  /** 브리핑/준비 단계에서 보여줄 다음 스테이지 적 수 */
  readonly upcoming = [0, 0, 0, 0];
  readonly input: InputManager;
  readonly renderer: Renderer;
  readonly ui: UI;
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
  private uiTimer = 0;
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
      onPrep: (id) => this.prepAction(id as PrepId),
      onPause: () => this.togglePause(),
    });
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

    this.renderer.draw(this);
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
        <li><b>준비 단계</b> 7일 동안 수리, 장애물·포탑 설치, 휴식, 스킬 강화. 행동마다 시간이 흘러요.</li>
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
    this.world.restore([], []);
    this.stage = 1;
    this.colony.scout(1, true); // 첫 정찰은 반드시 성공
    this.saveGame();
    this.showBriefing();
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
    stageCounts(this.stage, this.upcoming);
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
    this.ui.showModal(
      `<h2>STAGE ${this.stage} 정찰 보고</h2>
      <p class="muted">${calendarLabel(this.stage)} · ${this.scoutSummary()}</p>
      ${rows}${airHint}
      <p class="muted">성벽 ${Math.ceil(this.wall.hp)}/${this.wall.maxHp} · 💰 ${this.hero.gold} · ★${this.hero.upgradePoints} · 👥 ${this.colony.population}명</p>
      <button class="mbtn primary" data-act="prep">게임 준비 (7일)</button>`,
      { prep: () => this.startPrep() },
    );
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
    this.ui.showBar('prep');
    this.aimX = WORLD_W / 2;
    this.aimY = layout.fieldTop + 100;
    this.refreshPrepButtons();
    setKeepAwake(true);
  }

  private enterBattleView(): void {
    this.state = 'battle';
    this.prep.placing = null;
    this.ui.showBar('skills');
    this.ui.refreshSkillLabels(this.hero);
    this.crossX = WORLD_W / 2;
    this.crossY = layout.wallY * 0.5;
    setKeepAwake(true);
  }

  private startPrep(): void {
    this.prep.start(this.colony.laborPerMonth);
    this.ui.hideModal();
    this.ui.setPrepTab('defense');
    this.enterPrepView();
    this.saveSession();
    this.ui.toast('적 도착까지 7일. 행동할 때만 시간이 흘러요');
  }

  private startBattle(): void {
    this.world.startBattle(this.stage);
    this.world.turretRateMul = this.colony.turretRateMul;
    this.enterBattleView();
    this.saveSession();
    this.ui.toast(`⚔️ STAGE ${this.stage} 전투 시작!`);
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
      const month = c.endMonth({
        goldEarned: w.goldEarned,
        kinds: w.stageKinds,
        wallRatio: this.wall.hp / this.wall.maxHp,
        turretsLost: w.turretsLost,
      });
      this.hero.gold += bonus + month.income;
      // 정찰병은 승리 직후 다음 달 적을 살피러 떠난다
      const intel = c.scout(this.stage + 1);
      const moraleEnd = Math.round(c.morale);
      const scoutLine =
        intel.sent === 0
          ? '🔭 정찰병이 없어 다음 달 적 정보가 없어요'
          : `🔭 정찰병 ${intel.sent}명 출발${intel.lost ? ` → <b>${intel.lost}명 실종</b>` : ' → 전원 귀환'}`;
      const html = `<h2>STAGE ${this.stage} 클리어!</h2>
        <p>처치 ${w.kills} · 최고 콤보 ${w.bestCombo}<br>획득 골드 ${w.goldEarned} + 보너스 ${bonus} + 주민 수입 ${month.income}<br>
        레벨 업 ${w.levelsGained}회 → 강화 포인트 ★${this.hero.upgradePoints}</p>
        <p class="muted">🪖 병사 사기 ${moraleStart} → ${moraleEnd}${w.turretsLost ? ` (포탑 ${w.turretsLost}개 잃음)` : ''} · 숙련 Lv${c.profLevel}<br>
        🏠 새 주민 ${month.arrivals}명 합류 · 💰 회수 가능한 전리품 ${month.lootGold}G<br>
        ${scoutLine}</p>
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

  // ───────── 준비 단계 ─────────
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
    this.uiTimer -= dt;
    if (this.uiTimer <= 0) {
      this.uiTimer = 0.2;
      this.refreshPrepButtons();
    }
    this.tickAutosave(dt);
  }

  private action(id: PrepId): PrepAction {
    return PREP_ACTIONS.find((a) => a.id === id)!;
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

  /** 버튼을 눌렀을 때 실패 사유 (없으면 null) */
  private blockReason(id: PrepId): string | null {
    const a = this.action(id);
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
      case 'train':
        if (this.colony.profLevel >= COLONY.maxProfLevel) return '병사 숙련도가 최고 수준이에요';
        return this.cantAfford(a);
      default:
        return null;
    }
  }

  private prepAction(id: PrepId): void {
    if (this.state !== 'prep' || this.ui.modalOpen) return;
    if (id === 'start') {
      this.startBattle();
      return;
    }
    if (id === 'engineer' || id === 'scout') return this.openRole(id);
    if (id === 'residents') return this.openResidents();
    if (id === 'soldiers') return this.openSoldiers();
    const isPlace = id === 'barricade' || id === 'thorns';
    if (isPlace) {
      const kind = id === 'barricade' ? BARRICADE : THORNS;
      if (this.prep.placing === kind) {
        this.prep.placing = null;
        this.ui.toast('설치 모드 종료');
        this.refreshPrepButtons();
        return;
      }
    }
    const err = this.blockReason(id);
    if (err) {
      this.ui.toast(err);
      return;
    }
    const a = this.action(id);
    const h = this.hero;
    switch (id) {
      case 'barricade':
      case 'thorns':
        this.prep.placing = id === 'barricade' ? BARRICADE : THORNS;
        this.ui.toast('노란 영역을 탭해서 설치 (버튼을 다시 누르면 종료)');
        break;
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
    }
    this.refreshPrepButtons();
    this.saveSession();
  }

  // ───────── 인원 ─────────
  /** 전리품 회수: 일정 확률로 완전히 죽지 않은 몬스터의 기습 (D28) */
  private collectLoot(a: PrepAction): void {
    const c = this.colony;
    const res = c.collectLoot(a.labor);
    this.prep.lootDone = true;
    this.prep.spendLabor(a.labor);
    this.hero.gold += res.gold;
    const enemy = ENEMY_DEFS[res.kind].name;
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
        <p class="muted">공병 레벨이 오르면 기습 위험이 줄어요. (지금 ${Math.round(c.lootRiskChance * 100)}%)</p>`;
    }
    this.ui.showModal(`<h2>💰 전리품 회수</h2>${body}<button class="mbtn primary" data-act="ok">확인</button>`, {
      ok: () => {
        this.ui.hideModal();
        this.roleLevelToast('engineer', res.levelUps);
        this.refreshPrepButtons();
      },
    });
  }

  private openRole(role: RoleId): void {
    const c = this.colony;
    const r = c.roles[role];
    const d = ROLE_DEFS[role];
    const pct = (v: number): string => `${Math.round(v * 100)}%`;
    const stats =
      role === 'engineer'
        ? `이번 달 노동력 <b>🔨${this.prep.labor} / ${this.prep.laborMax}</b> (1명당 ${c.laborPerEngineer}인일)<br>
           전리품 회수 기습 위험 <b>${pct(c.lootRiskChance)}</b>`
        : `정찰 중 사망 위험 <b>${pct(c.scoutDeathChance)}</b> (1명당)<br>
           정보 하나를 <b>${c.scoutRedundancy}명</b>이 나눠 들고 감 (많을수록 정보가 덜 사라짐)<br>
           <small>배치 변경은 다음 정찰(스테이지 클리어 직후)부터 반영</small>`;
    const xpLine = r.level >= COLONY.maxRoleLevel ? '최고 레벨' : `경험 ${r.xp}/${c.xpToNext(r.level)}`;
    this.ui.showModal(
      `<h2>${d.icon} ${d.name} <small>Lv${r.level} · ${xpLine}</small></h2>
      <p class="muted">${d.work}</p>
      <p>${stats}</p>
      <div class="stepper">
        <button class="seg" data-act="minus">−</button>
        <div class="val"><b>${r.count}</b>명<br><small>대기 주민 ${c.idle}명</small></div>
        <button class="seg" data-act="plus">+</button>
      </div>
      <button class="mbtn" data-act="close">닫기</button>`,
      {
        minus: () => this.assignRole(role, -1),
        plus: () => this.assignRole(role, 1),
        close: () => {
          this.ui.hideModal();
          this.refreshPrepButtons();
        },
      },
    );
  }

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
    this.openRole(role);
  }

  private openResidents(): void {
    const c = this.colony;
    this.ui.showModal(
      `<h2>🏠 주민 <small>${c.idle}명 대기</small></h2>
      <p>요새 인구 <b>${c.population}명</b> (공병 ${c.roles.engineer.count} · 정찰병 ${c.roles.scout.count} · 대기 ${c.idle})</p>
      <p class="muted">대기 중인 주민은 잡일로 1명당 매달 ${COLONY.idleIncome}G를 벌어요.<br>
      매달 ${COLONY.monthlyArrivals}명이 새로 합류해요. 공병·정찰병 화면에서 +로 배치하세요.<br>
      <small>앞으로: 농부(단계 2), 과학자(단계 3), 평판에 따른 유입·이탈</small></p>
      <button class="mbtn" data-act="close">닫기</button>`,
      { close: () => this.ui.hideModal() },
    );
  }

  private openSoldiers(): void {
    const c = this.colony;
    const lvl = c.profLevel;
    const xpLine = lvl >= COLONY.maxProfLevel ? '최고 수준' : `${c.profXp % COLONY.profXpPerLevel}/${COLONY.profXpPerLevel}`;
    this.ui.showModal(
      `<h2>🪖 병사 <small>포탑을 운용하는 사람들</small></h2>
      <p>사기 <b>${Math.round(c.morale)}</b> → 연사 ×${c.moraleMul.toFixed(2)}<br>
      숙련 <b>Lv${lvl}</b> (${xpLine}) → 연사 ×${c.profMul.toFixed(2)}<br>
      포탑 연사 속도 <b>×${c.turretRateMul.toFixed(2)}</b></p>
      <p class="muted">사기: 승리 +${COLONY.moraleWin} (성벽 80% 이상 지키면 +${COLONY.moraleCleanWin}), 포탑 파괴 ${COLONY.moraleTurretLost}, 인원 사망 ${COLONY.moraleDeath}, 북방의 혹독함 매달 ${COLONY.moraleDrift}<br>
      숙련: 전투마다 +${COLONY.profXpBattle}, 🧙 주인공 탭의 "병사 훈련" +${COLONY.profXpTrain}</p>
      <button class="mbtn" data-act="close">닫기</button>`,
      { close: () => this.ui.hideModal() },
    );
  }

  private tryPlace(x: number, y: number): void {
    const kind = this.prep.placing;
    if (kind === null) return;
    if (x < 10 || x > WORLD_W - 10 || y < layout.buildMinY || y > layout.buildMaxY) {
      this.ui.toast('노란 영역 안에 설치하세요');
      return;
    }
    const id: PrepId = kind === BARRICADE ? 'barricade' : 'thorns';
    const err = this.blockReason(id);
    if (err) {
      this.ui.toast(err);
      this.prep.placing = null;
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
    this.pay(this.action(id));
    this.refreshPrepButtons();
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
        this.pay(this.action('upgrade'));
        o.apply();
        this.ui.hideModal();
        this.ui.toast(`${o.icon} ${o.title}!`);
        vibrate(HAPTIC.levelUp);
        this.refreshPrepButtons();
        this.saveSession();
      };
    });
    html += '<button class="mbtn" data-act="cancel">나중에</button>';
    this.ui.showModal(html, acts);
  }

  private prepSub(id: PrepId): string | undefined {
    const c = this.colony;
    switch (id) {
      case 'upgrade':
        return `반나절 · ★${this.hero.upgradePoints}`;
      case 'loot':
        return this.prep.lootDone ? '회수 완료' : `🔨4 · ${c.lootGold}G`;
      case 'engineer':
      case 'scout':
        return `${c.roles[id].count}명 · Lv${c.roles[id].level}`;
      case 'residents':
        return `${c.idle}명 대기 · 총 ${c.population}명`;
      case 'soldiers':
        return `사기 ${Math.round(c.morale)} · 숙련 Lv${c.profLevel}`;
      default:
        return undefined;
    }
  }

  private refreshPrepButtons(): void {
    for (const a of PREP_ACTIONS) {
      const blocked = a.id !== 'start' && this.blockReason(a.id) !== null;
      const placingId = this.prep.placing === BARRICADE ? 'barricade' : this.prep.placing === THORNS ? 'thorns' : '';
      this.ui.setPrep(a.id, blocked, a.id === placingId, this.prepSub(a.id));
    }
    const pts = this.hero.upgradePoints;
    this.ui.setTabBadge('hero', pts > 0 ? `★${pts}` : '');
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
