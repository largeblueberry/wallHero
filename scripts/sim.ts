// 밸런스 시뮬레이션: 브라우저 없이 world.ts 전투를 봇으로 돌려 난이도·성능을 확인한다.
//
//   npm run sim                         기본: 똑똑한 봇, 1~8스테이지, 3회
//   npm run sim -- --bot dumb           강화·포탑 구매를 안 하는 봇
//   npm run sim -- --stages 12 --runs 1
//   npm run sim -- --from 12 --stages 15 --skills 3   후반 스트레스 (모든 스킬 Lv3)
//   npm run sim -- --check-save         전투 중 저장→복원이 상태를 보존하는지 검사
//   npm run sim -- --intel              정찰병 수·레벨별 생존률과 정보 확보율 표
//   npm run sim -- --farm               농사·식량·평판 2년 시뮬레이션 (겨울에 굶지 않는지)
//   npm run sim -- --farm --policy potato   한 작물만 키우는 정책 등 비교 (mix|potato|corn|grain|none)
//
// 봇은 매 프레임 "성벽에 가장 가까운 적"을 조준하고 쓸 수 있는 스킬을 전부 쏜다.
// 사람보다 조준은 정확하고 판단은 단순하다. 숫자는 상대 비교용으로 보면 된다.
import { Colony } from '../src/colony';
import { CROPS, CROP_IDS, Farm, monthOf } from '../src/farm';
import type { CropId } from '../src/farm';
import { WORLD_W, computeLayout, layout } from '../src/config';
import { BALLISTA, BARRICADE, CANNON, THORNS } from '../src/defs';
import { Hero, Wall, rollUpgrades } from '../src/hero';
import { World } from '../src/world';

const args = process.argv.slice(2);
const opt = (name: string, def: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};
const flag = (name: string): boolean => args.includes(`--${name}`);

const bot = opt('bot', 'smart');
const from = Number(opt('from', '1'));
const stages = Number(opt('stages', '8'));
const runs = Number(opt('runs', '3'));
const skillLevel = Number(opt('skills', '0'));

computeLayout(390, 844, 168); // 일반적인 안드로이드 폰 세로 화면

function newWorld(): { hero: Hero; wall: Wall; world: World } {
  const hero = new Hero();
  const wall = new Wall();
  const world = new World(hero, wall);
  world.grid.resize(WORLD_W, layout.worldH);
  return { hero, wall, world };
}

/** 봇 한 프레임: 가장 앞의 적을 조준하고 모든 스킬 발사 */
function botStep(world: World): void {
  let ax = WORLD_W / 2;
  let ay = layout.wallY * 0.5;
  let by = -Infinity;
  for (let i = 0; i < world.enemies.count; i++) {
    const e = world.enemies.items[i];
    if (e.active && e.y > by) {
      by = e.y;
      ax = e.x;
      ay = e.y;
    }
  }
  world.aimX = ax;
  world.aimY = ay;
  for (let s = 0; s < 6; s++) world.fireSkill(s, ax, ay);
}

function checkSave(): void {
  const a = newWorld();
  a.world.startBattle(5);
  for (let f = 0; f < 60 * 35; f++) {
    botStep(a.world);
    a.world.update(1 / 60);
  }
  const snap = a.world.snapshot();
  const json = JSON.stringify(snap);
  const b = newWorld();
  b.hero.fromData(a.hero.toData());
  b.wall.hp = a.wall.hp;
  b.world.startBattle(5);
  b.world.restoreBattle(JSON.parse(json));
  const alive = (w: World): number => {
    let n = 0;
    for (let i = 0; i < w.enemies.count; i++) if (w.enemies.items[i].active) n++;
    return n;
  };
  const checks: [string, unknown, unknown][] = [
    ['살아있는 적', alive(a.world), alive(b.world)],
    ['남은 적(종류별)', a.world.remaining.join(','), b.world.remaining.join(',')],
    ['처치 수', a.world.kills, b.world.kills],
    ['드래곤', a.world.boss !== null, b.world.boss !== null],
    ['경과 시간', a.world.time.toFixed(2), b.world.time.toFixed(2)],
  ];
  console.log(`전투 35초 시점 스냅샷: ${(json.length / 1024).toFixed(1)}KB`);
  let ok = true;
  for (const [name, x, y] of checks) {
    const same = x === y;
    ok &&= same;
    console.log(`  ${same ? '✓' : '✗'} ${name}: ${x} → ${y}`);
  }
  // 복원한 전투가 끝까지 정상 진행되는지
  let r = null;
  for (let f = 0; f < 60 * 300 && !r; f++) {
    botStep(b.world);
    r = b.world.update(1 / 60);
  }
  console.log(`  복원 후 계속 진행: ${r ?? 'timeout'}`);
  console.log(ok ? '저장/복원 OK' : '저장/복원 불일치!');
  process.exitCode = ok ? 0 : 1;
}

/** 정찰병 수와 레벨에 따라 평균적으로 얼마나 죽고, 정보를 얼마나 가져오는지 */
function intelTable(): void {
  const trials = 4000;
  console.log('정찰병 수 × 레벨 → 평균 실종 / 정보 확보율 (적 4종 스테이지, ' + trials + '회 평균)');
  for (const level of [1, 5, 9]) {
    const cells: string[] = [];
    for (let n = 1; n <= 6; n++) {
      let lost = 0;
      let known = 0;
      for (let t = 0; t < trials; t++) {
        const c = new Colony();
        c.roles.scout.count = n;
        c.roles.scout.level = level;
        const i = c.scout(5);
        lost += i.lost;
        known += i.kindKnown.filter(Boolean).length + i.countKnown.filter(Boolean).length;
      }
      cells.push(`${n}명: 실종 ${(lost / trials).toFixed(2)} 정보 ${Math.round((known / trials / 8) * 100)}%`);
    }
    console.log(`  Lv${level}  ${cells.join(' | ')}`);
  }
  const c = new Colony();
  for (const level of [1, 3, 5, 7, 9]) {
    c.roles.engineer.level = level;
    c.roles.scout.level = level;
    console.log(`  Lv${level}: 전리품 기습 ${Math.round(c.lootRiskChance * 100)}%, 정찰병 1명 사망 ${Math.round(c.scoutDeathChance * 100)}%, 공병 1명 노동력 ${c.laborPerEngineer}`);
  }
}

/**
 * 농사 2년. 전투는 매달 이긴 것으로 치고(골드 100, 포탑 4개), 사람 배치만 정책대로 한다.
 * 정책: 인구의 일정 비율을 농부로 두고, 작물 비율대로 나눈다.
 */
function farmSim(): void {
  const policy = opt('policy', 'mix');
  const shares: Record<string, Record<CropId, number>> = {
    mix: { potato: 0.25, wheat: 0.3, corn: 0.2, rice: 0.25 },
    potato: { potato: 1, wheat: 0, corn: 0, rice: 0 },
    corn: { potato: 0, wheat: 0, corn: 1, rice: 0 },
    grain: { potato: 0, wheat: 0.5, corn: 0, rice: 0.5 },
    none: { potato: 0, wheat: 0, corn: 0, rice: 0 },
  };
  const share = shares[policy] ?? shares.mix;
  const farmRatio = Number(opt('ratio', '0.45'));
  const runs = Number(opt('runs', '1'));
  let starvedMonths = 0;
  let totalEvents = 0;
  for (let run = 0; run < runs; run++) {
    const colony = new Colony();
    const farm = new Farm();
    const hero = new Hero();
    const verbose = runs === 1;
    if (verbose) console.log(`정책 ${policy}, 농부 비율 ${farmRatio}`);
    for (let stage = 1; stage <= 24; stage++) {
      const month = monthOf(stage);
      // 배치: 대기 주민을 농부로, 목표 비율에 맞춰
      const pop = colony.population + farm.farmers;
      const target = Math.round(pop * farmRatio);
      for (const c of CROP_IDS) {
        const want = Math.round(target * share[c]);
        while (farm.assign[c] < want && colony.idle > 0) {
          farm.assign[c]++;
          colony.idle--;
        }
        while (farm.assign[c] > want) {
          farm.assign[c]--;
          colony.idle++;
        }
      }
      const eaters = colony.population + farm.farmers + colony.soldierEaters(4);
      farm.meal = farm.monthsOfFood(eaters) < 1.5 ? 'lean' : 'normal';
      farm.plant(month);
      const fr = farm.endMonth(month, eaters);
      colony.removePeople(fr.sickDeaths + fr.leavers); // 말라리아 사망은 farm에서 이미 농부 수에서 뺐다
      hero.sanity = Math.max(0, hero.sanity + fr.sanity);
      const idleFarmers = CROP_IDS.reduce((s, c) => s + (farm.fields[c] ? 0 : farm.assign[c]), 0);
      const m = colony.endMonth({
        goldEarned: 100, kinds: [0], wallRatio: 1, turretsLost: 0,
        moraleFromFood: fr.morale, repFromFood: fr.rep, idleWorkers: colony.idle + idleFarmers, nextMonth: monthOf(stage + 1),
      });
      if (fr.shortage) starvedMonths++;
      totalEvents += fr.events.length;
      if (verbose) {
        const stock = CROP_IDS.map((c) => `${CROPS[c].icon}${Math.round(farm.stock[c])}`).join(' ');
        const harvest = Object.entries(fr.harvest).map(([c, v]) => `${CROPS[c as CropId].icon}+${v}`).join(' ');
        console.log(
          `  ${String(month).padStart(2)}월 인구 ${String(colony.population + farm.farmers).padStart(3)} (농부 ${String(farm.farmers).padStart(2)}) ` +
            `소비 ${String(fr.need).padStart(5)} ${fr.shortage ? '❗굶주림' : farm.meal === 'lean' ? '절약  ' : '보통  '} ` +
            `창고 ${stock.padEnd(22)} 수확 ${harvest.padEnd(16)} 사기 ${Math.round(colony.morale)} 평판 ${Math.round(colony.reputation)} ` +
            `합류 ${m.arrivals}${m.refugees ? `+난민${m.refugees}` : ''} ${fr.events.map((e) => e.icon).join('')}`,
        );
      }
    }
  }
  if (runs > 1) console.log(`정책 ${policy}: ${runs}회 × 24달, 굶은 달 평균 ${(starvedMonths / runs).toFixed(1)}, 질병·재해 평균 ${(totalEvents / runs).toFixed(1)}건`);
}

function runOnce(): void {
  const { hero, wall, world } = newWorld();
  const colony = new Colony();
  if (skillLevel > 0) for (const s of hero.skills) {
    s.unlocked = true;
    s.level = skillLevel;
  }
  world.addTurret(CANNON);
  world.addTurret(BALLISTA);
  for (let i = 0; i < 6; i++) world.addObstacle(i % 2 ? THORNS : BARRICADE, 40 + i * 55, layout.wallY - 120);

  for (let stage = from; stage <= stages; stage++) {
    world.startBattle(stage);
    world.turretRateMul = colony.turretRateMul;
    hero.sanity = hero.maxSanity;
    hero.stamina = hero.maxStamina;
    hero.mana = hero.maxMana;
    let t = 0;
    let result = null;
    let maxEnemies = 0;
    let worst = 0;
    let total = 0;
    let frames = 0;
    const dt = 1 / 60;
    while (t < 400 && !result) {
      botStep(world);
      const t0 = performance.now();
      result = world.update(dt);
      const ms = performance.now() - t0;
      worst = Math.max(worst, ms);
      total += ms;
      frames++;
      maxEnemies = Math.max(maxEnemies, world.enemies.count);
      t += dt;
    }
    console.log(
      `  stage ${String(stage).padStart(2)}: ${(result ?? 'timeout').padEnd(4)} ${t.toFixed(0).padStart(3)}s ` +
        `처치 ${String(world.kills).padStart(4)}  성벽 ${wall.hp.toFixed(0).padStart(4)}/${wall.maxHp}  ` +
        `최대 적 ${String(maxEnemies).padStart(4)}  프레임 평균 ${(total / frames).toFixed(2)}ms 최악 ${worst.toFixed(2)}ms  ` +
        `Lv ${hero.level} 정신력 ${hero.sanity.toFixed(0)} 포탑 ${world.turrets.length} ` +
        `사기 ${Math.round(colony.morale)} 연사 ×${colony.turretRateMul.toFixed(2)}`,
    );
    if (result !== 'win' && from === 1) return;
    // 전투 sim에서는 식량은 "보통 식사, 굶지 않음"으로 가정 (농사는 --farm에서 따로 본다)
    colony.endMonth({
      goldEarned: world.goldEarned, kinds: world.stageKinds, wallRatio: wall.hp / wall.maxHp, turretsLost: world.turretsLost,
      moraleFromFood: 1, repFromFood: 1, idleWorkers: colony.idle, nextMonth: monthOf(stage + 1),
    });
    colony.scout(stage + 1);
    if (bot === 'smart') colony.train();
    wall.hp = wall.maxHp;
    if (bot === 'smart') {
      while (hero.upgradePoints > 0) {
        hero.upgradePoints--;
        rollUpgrades(hero, wall)[0].apply();
      }
      let k = 0;
      while (hero.gold >= 50 && world.freeSlots() > 0) {
        hero.gold -= 50;
        world.addTurret(k++ % 2 ? CANNON : BALLISTA);
      }
    }
  }
}

if (flag('check-save')) checkSave();
else if (flag('intel')) intelTable();
else if (flag('farm')) farmSim();
else {
  console.log(`봇: ${bot}, 스테이지 ${from}~${stages}, ${runs}회${skillLevel ? `, 스킬 전부 Lv${skillLevel}` : ''}`);
  for (let r = 1; r <= runs; r++) {
    console.log(`#${r}`);
    runOnce();
  }
}
