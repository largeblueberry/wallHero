// 게임 전체 흐름(상태 머신)과 메인 루프.
//   title → briefing → prep(7일) → battle → result → briefing(다음 스테이지) ...
import { calendarLabel } from './calendar';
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
      const where = session.phase === 'battle' ? '전투 중' : `준비 중 · ${Math.ceil(session.daysLeft)}일 남음`;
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
    this.world.restore([], []);
    this.stage = 1;
    this.saveGame();
    this.showBriefing();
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
      hasAir ||= air;
      rows += `<div class="enemy-row"><span class="shape ${air ? 'air' : 'ground'}" style="background:${d.color}"></span>
        <div><b>${d.name}</b> ×${c} <span class="tag ${air ? 'air' : ''}">${air ? '공중' : '지상'}</span><br><small>${d.note}</small></div></div>`;
    });
    const airHint = hasAir
      ? '<p class="hint">⚠ 공중 유닛은 장애물을 무시하고 포탑부터 노려요. 화염 계열은 닿지 않으니 대공 포탑·화살·번개창·미사일로 대비하세요.</p>'
      : '';
    this.ui.showModal(
      `<h2>STAGE ${this.stage} 정찰 보고</h2>
      <p class="muted">${calendarLabel(this.stage)} · 다음 적이 성벽으로 다가오고 있어요.</p>
      ${rows}${airHint}
      <p class="muted">성벽 ${Math.ceil(this.wall.hp)}/${this.wall.maxHp} · 💰 ${this.hero.gold} · ★${this.hero.upgradePoints}</p>
      <button class="mbtn primary" data-act="prep">게임 준비 (7일)</button>`,
      { prep: () => this.startPrep() },
    );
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
    this.prep.start();
    this.ui.hideModal();
    this.enterPrepView();
    this.saveSession();
    this.ui.toast('적 도착까지 7일. 행동할 때만 시간이 흘러요');
  }

  private startBattle(): void {
    this.world.startBattle(this.stage);
    this.enterBattleView();
    this.saveSession();
    this.ui.toast(`⚔️ STAGE ${this.stage} 전투 시작!`);
  }

  /** 앱을 닫았다 켰을 때: 저장된 준비/전투 상태로 복귀하고 일시정지 화면부터 보여준다 */
  private resumeSession(s: SessionData): void {
    this.ui.hideModal();
    this.applySave(s);
    stageCounts(this.stage, this.upcoming);
    if (s.phase === 'battle' && s.battle) {
      this.world.startBattle(this.stage);
      this.world.restoreBattle(s.battle);
      this.enterBattleView();
    } else {
      this.prep.daysLeft = s.daysLeft;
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
      this.hero.gold += bonus;
      const html = `<h2>STAGE ${this.stage} 클리어!</h2>
        <p>처치 ${w.kills} · 최고 콤보 ${w.bestCombo}<br>획득 골드 ${w.goldEarned} + 보너스 ${bonus}<br>
        레벨 업 ${w.levelsGained}회 → 강화 포인트 ★${this.hero.upgradePoints}</p>
        <p class="muted">강화 포인트는 준비 단계의 "스킬 강화"에서 사용해요.</p>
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
    return null;
  }

  private pay(a: PrepAction): void {
    this.hero.gold -= a.gold;
    this.hero.stamina -= a.stamina;
    this.prep.spend(a.days, this.hero);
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
      case 'upgrade':
        if (this.hero.upgradePoints <= 0) return '강화 포인트가 없어요 (전투에서 경험치를 모으세요)';
        return null;
      case 'rest':
      case 'sleep':
        if (this.hero.stamina >= this.hero.maxStamina && this.hero.sanity >= this.hero.maxSanity) return '이미 충분히 쉬었어요';
        return null;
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
    }
    this.refreshPrepButtons();
    this.saveSession();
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

  private refreshPrepButtons(): void {
    for (const a of PREP_ACTIONS) {
      const blocked = a.id !== 'start' && this.blockReason(a.id) !== null;
      const placingId = this.prep.placing === BARRICADE ? 'barricade' : this.prep.placing === THORNS ? 'thorns' : '';
      const sub = a.id === 'upgrade' ? `반나절 · ★${this.hero.upgradePoints}` : undefined;
      this.ui.setPrep(a.id, blocked, a.id === placingId, sub);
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
      daysLeft: this.prep.daysLeft,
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
