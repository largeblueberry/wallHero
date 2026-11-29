# 기술 설계 (Tech Architecture)

wallHero의 **코드 구조, 최적화, 빌드·배포**를 정리한 문서입니다.
게임 규칙은 [gameArchitecture.md](gameArchitecture.md), 결정의 이유는 [decisions.md](decisions.md)를 보세요.

---

## 1. 기술 스택

| 항목 | 선택 | 이유 |
|---|---|---|
| 언어 | TypeScript (strict) | 타입 덕분에 리팩터링이 안전함. Kotlin과 문법이 비슷함 |
| 렌더링 | HTML5 Canvas 2D | 도형 수천 개를 그리기에 충분히 빠르고 단순함 |
| UI | HTML/CSS (DOM) | 버튼·텍스트·모달은 DOM이 훨씬 쉽고 터치 처리도 좋음 |
| 개발 도구 | Vite | 저장하면 바로 반영되는 개발 서버 + 빌드 |
| 런타임 라이브러리 | **없음** | 게임 실행 중에는 외부 코드를 쓰지 않음 |
| 배포 | PWA + GitHub Pages | 폰에 설치해서 오프라인 실행 |

빌드 결과물은 JS 약 64KB(gzip 22KB) + HTML + 아이콘이 전부입니다.

## 2. 계층 구조

```
┌─────────────────────────────────────────────────────────┐
│ 흐름        game.ts  상태 머신 + 메인 루프, 모든 것을 조립  │
├──────────────┬──────────────┬───────────────────────────┤
│ 입력          │ 표현          │ 플랫폼                     │
│ input.ts     │ render.ts     │ save.ts, settings.ts      │
│              │ ui.ts         │ device.ts (진동·화면 유지) │
│              │               │ sw-template.js, manifest  │
├──────────────┴──────────────┴───────────────────────────┤
│ 시뮬레이션   world.ts (전투), prep.ts (준비)   ← DOM 모름  │
├─────────────────────────────────────────────────────────┤
│ 모델        hero.ts, entities.ts, colony.ts(인원), farm.ts(농사) │
├─────────────────────────────────────────────────────────┤
│ 데이터      defs.ts, config.ts, calendar.ts ← 숫자와 표만 │
├─────────────────────────────────────────────────────────┤
│ 엔진 부품   pool.ts, grid.ts            ← 게임과 무관      │
└─────────────────────────────────────────────────────────┘
        의존 방향: 위 → 아래 (아래 계층은 위를 모름)
```

### 이렇게 나눈 이유

1. **시뮬레이션이 화면을 모른다.** `world.ts`는 `document`, `canvas`를 전혀 쓰지 않습니다. 그래서 **Node에서 브라우저 없이 전투를 돌릴 수 있습니다.** 밸런스 시뮬레이션이 이렇게 가능했습니다.
   - 안드로이드 비유: View 없이 ViewModel을 단위 테스트하는 것.
2. **데이터와 로직을 분리했다.** 적·스킬·포탑은 클래스 상속이 아니라 `defs.ts`의 **표 한 줄**입니다. 밸런스 조정은 이 파일 하나에서 끝나고, 새 적은 표에 한 줄 추가로 시작합니다.
3. **표현을 둘로 나눴다.** 수천 개를 그리는 건 Canvas(`render.ts`), 누르고 읽는 건 DOM(`ui.ts`).
   - 안드로이드 비유: 커스텀 View의 `onDraw()`와 일반 Button 위젯을 같이 쓰는 것.
4. **흐름은 한 곳에서.** "준비 → 전투 → 결과" 전환은 전부 `game.ts`에 있습니다. 다른 파일은 서로를 직접 부르지 않고 `game.ts`가 조립합니다.
   - 시뮬레이션이 바깥에 알릴 일(포탑 파괴, 드래곤 등장 등)은 **이벤트**로만 내보냅니다 (`world.onEvent`). 진동이나 토스트로 바꾸는 건 `game.ts`가 합니다. 그래서 `world.ts`는 여전히 진동 API를 모르고, Node에서도 돌아갑니다.
5. **엔진 부품은 범용으로.** `Pool`, `SpatialGrid`는 wallHero를 몰라서 다른 게임에도 그대로 쓸 수 있습니다.

## 3. 파일별 책임

| 파일 | 줄 수(약) | 책임 | 의존 |
|---|---|---|---|
| `main.ts` | 16 | 시작점, 서비스 워커 등록, 개발 서버에서 `window.__game` 노출 | game |
| `game.ts` | 997 | 상태 머신, 메인 루프, 준비 행동·비용 검사, 배치 모드, 상세 시트 내용, 달 마무리 조립, 저장·이어하기, 설정, 이벤트→진동 | 거의 전부 |
| `world.ts` | 1025 | 전투: 생성·이동·공격·스킬·포탑·투사체·보상·헛것·콤보, 전투 스냅샷 | config, defs, entities, grid, pool, hero(타입) |
| `colony.ts` | 372 | 인원(주민·공병·정찰병), 역할 레벨, 전리품·정찰 확률, 숨은 병사의 사기·숙련, 평판·합류·난민, 한 달 마무리 | config, defs |
| `farm.ts` | 370 | 작물 4종, 파종·수확·썩음·첫서리, 식사·식단, 작물 질병 4종 | calendar |
| `science.ts` | 140 | 서고, 과학자, 매달 과학, 유지비·겨울 난방비, 몬스터 표본 | calendar |
| `prep.ts` | 132 | 주인공 7일 + 공병 노동력 예산, 행동 비용표, 요새 화면 탭 정의 | config |
| `ui/fortress.ts` | 294 | 🏰 요새 화면 (준비 단계 전체 화면): 상단·할 일·정찰·탭 5개·하단 | calendar, colony, config, defs, farm, prep, game(타입) |
| `calendar.ts` | 42 | 스테이지 → 실제 달(스테이지 1 = 3월)·계절·연차 | - |
| `hero.ts` | 174 | 주인공 수치·성장·직렬화, 성벽, 강화 선택지 | defs |
| `entities.ts` | 141 | Enemy, Projectile, FloatText… 필드만 있는 데이터 클래스 | - |
| `defs.ts` | 159 | 모든 밸런스 수치, 스테이지 구성 | config |
| `config.ts` | 52 | 상수, 화면 레이아웃 계산 | - |
| `pool.ts` | 57 | 오브젝트 풀 | - |
| `grid.ts` | 106 | 공간 분할 그리드 | entities(타입) |
| `render.ts` | 752 | Canvas 그리기 (피격 반짝임, 데미지 숫자, 콤보, 범위 미리보기, 정찰 `???` 포함) | calendar, config, defs, entities, settings, game(타입) |
| `ui.ts` | 150 | 전투 스킬 버튼, 장애물 배치 바, 모달·상세 시트, 토스트 | defs |
| `input.ts` | 119 | 터치·마우스·키보드 | config |
| `save.ts` | 122 | 체크포인트·세션 저장, 버전 마이그레이션 (localStorage) | colony, farm, hero·prep·world(타입) |
| `settings.ts` | 41 | 사용자 설정 저장 | - |
| `device.ts` | 62 | 진동 패턴, 화면 꺼짐 방지 (Wake Lock) | settings |
| `scripts/sim.ts` | 278 | 밸런스 시뮬레이션·저장 검사·정찰 확률표·농사 2년 (Node) | colony, farm, config, defs, hero, world |
| **합계** | **약 5,500** | | |

## 4. 상태 머신 (`game.ts`)

```
          새 게임 / 이어하기
 title ───────────────────────→ briefing ──"게임 준비"──→ prep
   ▲                               ▲                       │ 7일 끝 / "전투 시작"
   │                               │                       ▼
   │                    "다음 스테이지"│                   battle
   │                               │                       │
   │                            result ←── 승리/패배 ───────┘
   └──────── "타이틀로" ─────────────┘   (패배 시 "다시 도전" → 저장 불러오기 → briefing)
```

- **모달이 열려 있으면 시뮬레이션이 멈춥니다** (`ui.modalOpen`). 일시정지, 강화 선택, 브리핑, 설정이 모두 이 규칙 하나로 처리됩니다.
- 앱이 백그라운드로 가면(`visibilitychange`) **세션을 저장하고** 자동으로 일시정지합니다.
- title의 "이어하기"는 세션이 있으면 `resumeSession()` → prep 또는 battle로 바로 들어가서 일시정지 화면을 띄웁니다. 세션이 없으면 체크포인트 → briefing.
- prep/battle에 들어갈 때 화면 꺼짐 방지를 켜고, title/result에서 끕니다.

### 화면 구성 (단계 2.5부터)

| 상태 | 보이는 것 | 그리는 쪽 |
|---|---|---|
| title / briefing / result | 전장(Canvas) 위의 가운데 모달 | `ui.ts` |
| prep | **🏰 요새 화면**(전체 화면 DOM). 전장 그리기는 멈춤 | `ui/fortress.ts` |
| prep + 배치 중 (`prep.placing !== null`) | 전장 + 하단 배치 바(바리케이드·가시밭·완료) | `render.ts` + `ui.ts` |
| battle | 전장 + 하단 스킬 버튼 | `render.ts` + `ui.ts` |

**요새 화면의 그리기 방식** (`ui/fortress.ts`)
- **상태를 받아 HTML 문자열을 만들고 통째로 다시 그립니다** (`render(game)`). 준비 단계는 시간이 행동할 때만 흐르므로 매 프레임 그릴 필요가 없어요. 행동·배치·탭 전환 직후에만 `game.refreshFortress()`가 부릅니다. 스크롤 위치는 유지돼요.
- 버튼에는 `data-act` / `data-arg`만 붙이고, 클릭은 루트 하나에서 받아(이벤트 위임) `game.fortressAct(act, arg)`로 넘깁니다. 뷰는 규칙을 모르고, 규칙은 `game.ts`(행동·비용 검사 `actionBlock()`)에 있어요.
  - 안드로이드 비유: View는 상태를 그리기만 하고 클릭은 ViewModel로 넘기는 단방향 구조예요. Compose의 "상태 → UI" 재구성과 같은 발상을 문자열로 한 것이에요.
- 스타일은 모두 `#fortress` 아래로 묶어서(index.html) 전투 UI·모달의 클래스와 섞이지 않게 했어요.
- 상세 정보는 **아래에서 올라오는 시트**(`ui.showSheet`)로 보여줘요. 모달과 같은 요소를 쓰되 바깥을 누르면 닫혀요. 결과·이벤트·선택처럼 꼭 확인해야 하는 건 가운데 모달(`ui.showModal`)이에요.
- 디자인 원본은 `mockups/fortress.html`(눌러볼 수 있는 시안)이에요.

## 5. 메인 루프

`requestAnimationFrame`으로 매 프레임 실행됩니다.

```
frame(now)
 ├ 배터리 절약 모드면 33ms가 안 지났을 때 건너뜀 (≈30fps)
 ├ dt = min(0.05초, 경과 시간)      ← 탭 전환 후 돌아와도 시간이 튀지 않게
 ├ 일시정지 키 확인
 ├ battle이면 updateBattle(dt)
 │    ├ 스와이프/키보드 → 조준경 이동
 │    ├ 헛것 흔들림 적용 → 실제 조준점
 │    ├ 스킬 키 → world.fireSkill()
 │    ├ world.update(dt) → 'win' | 'lose' | null
 │    └ 4초마다 세션 자동 저장
 ├ prep이면 updatePrep(dt) (탭 → 장애물 설치, 7일 다 썼으면 전투 시작)
 │    ※ 준비 단계의 시간은 프레임이 아니라 행동(prep.spend)으로만 줄어듦
 ├ renderer.draw()
 └ ui.updateSkills()  (쿨타임 표시, 바뀐 값만)
```

### `world.update(dt)` 순서 (순서가 중요)

```
1. 적 생성 (웨이브 타이머)
2. 주인공 회복·정신력 감소·쿨타임
3. 적 이동·공격            ← 여기서 죽은 적은 active=false 표시만
   └ 성벽이 10% 단위로 줄었으면 'wallHit' 이벤트
4. enemies.compact()       ← 죽은 적 회수
5. grid.build()            ← 정리된 목록으로 그리드 생성
6. 포탑 → 투사체 → 화염방사기 → 독늪   ← 모두 그리드로 적을 찾음
7. 보석 → 파티클 → 헛것 → 번쩍임 → 데미지 숫자 → 콤보 타이머
8. 나머지 풀 compact()
9. 승패 판정
```

### 이벤트 (`WorldEvent`)

| 이벤트 | 발생 | game.ts의 반응 |
|---|---|---|
| `levelUp` | 경험치로 레벨업 | 토스트 + 진동 |
| `wallHit` | 성벽 내구도가 10% 칸 하나 줄어듦 | 진동 |
| `barricadeLost` / `turretLost` | 구조물 파괴 | 진동 (+ 토스트) |
| `bossSpawn` / `bossKill` | 드래곤 등장·처치 | 토스트 + 진동 |

진동 패턴은 `device.ts`의 `HAPTIC` 한 곳에 모여 있습니다.

**왜 이 순서인가:** 그리드는 "적 배열의 몇 번째"라는 **인덱스**를 저장합니다. 배열을 정리(compact)하면 인덱스가 바뀌므로, **정리 → 그리드 생성** 순서를 지켜야 합니다. 그 뒤로 다음 프레임 정리 전까지는 적을 죽여도 표시만 하고 배열은 그대로 두기 때문에 인덱스가 유지됩니다. 프레임 사이에 스킬을 쏠 때도 이 그리드를 안전하게 쓸 수 있습니다.

## 6. 최적화

| 문제 | 해결 | 위치 |
|---|---|---|
| 매 프레임 `new` → GC가 돌면서 렉 | **오브젝트 풀**: 적 4,000, 투사체 2,500, 파티클 900, 보석 4,000을 재사용 | `pool.ts` |
| 루프 중 배열 삭제 → 인덱스 꼬임, 비용 | 죽이면 `active=false`만 → 프레임 끝에 `compact()` 한 번 | `pool.ts` |
| 적 2,000 × 투사체 500 = 100만 번 거리 계산 | **공간 분할 그리드** (40×40 칸): 근처 칸만 검사 | `grid.ts` |
| 그리드가 매 프레임 배열을 새로 만듦 | `Int32Array` 연결 리스트 (`head[칸]`, `next[적]`): 할당 0 | `grid.ts` |
| 원 2,000개를 따로 그리면 느림 | **배치 렌더링**: 같은 종류는 path 하나에 모아 `fill()` 1번 | `render.ts` |
| 정적인 배경을 매 프레임 다시 그림 | 보이지 않는 Canvas에 한 번 그려두고 `drawImage`로 복사 | `render.ts` |
| 고해상도 폰(DPR 3~4) 픽셀 폭발 | DPR 최대 2로 제한 | `render.ts` |
| 매 프레임 DOM 수정 → 레이아웃 계산 | 쿨타임·클래스가 **바뀔 때만** DOM 수정 | `ui.ts` |
| 준비 단계에서 빈 전장을 60fps로 계속 그림 | 요새 화면이 떠 있으면 전장 그리기 생략, 요새 화면은 행동했을 때만 다시 그림 | `game.ts`, `ui/fortress.ts` |
| 재사용된 적을 유도탄이 계속 쫓음 | 적마다 `gen` 번호 → 번호가 다르면 다른 적 | `world.ts` |
| 번개창이 같은 적을 여러 번 맞힘 | 시전마다 `castId`, 적은 `lastHit`로 중복 방지 | `world.ts` |
| 장애물 충돌을 모든 적이 검사 | 가장 위 장애물보다 위에 있는 적은 검사 생략 | `world.ts` |
| 파티클이 너무 많아짐 | 700개를 넘으면 새 파티클을 줄임 | `world.ts` |
| 데미지 숫자가 화면을 덮음 | 한 방짜리 공격만 표시, 풀 최대 60개 | `world.ts` |
| 피격 반짝임에 적마다 그리기 호출 | 맞은 적만 path 하나에 모아 흰색으로 한 번 더 `fill()` | `render.ts` |

**측정 결과** (Node 시뮬레이션): 적 1,100마리 상황에서 로직 계산이 한 프레임에 **1ms 이하**입니다(60fps 예산은 16.7ms). 헤드리스 Chrome에서는 5스테이지 드래곤 + 헛것 상황에서 60fps가 나왔습니다. 실제 저가형 폰은 렌더링이 병목일 수 있습니다. 화면 왼쪽 아래의 `fps · 적 수`로 확인하세요.

## 7. 좌표계와 레이아웃 (`config.ts`)

- 가로는 항상 **360 월드 단위**로 고정하고, 세로는 기기 비율에 따라 늘어납니다.
  → 어느 폰에서든 좌우 밸런스(포탑 위치, 사거리)가 같습니다.
- 성벽 위치 = 화면 높이 - 하단 버튼 영역 - 74.
- 장애물 위치는 `y`가 아니라 **성벽으로부터의 거리 `dy`**로 저장합니다. 화면 높이가 다른 기기에서 불러와도 성벽과의 거리가 유지됩니다.
- PC에서는 `#app` 너비를 `min(100vw, 62vh)`로 제한해서 세로 화면처럼 보이게 합니다.

## 8. 입력 (`input.ts`)

- Pointer Events 하나로 터치와 마우스를 모두 처리합니다.
- **첫 손가락만** 조준에 씁니다. 스킬 버튼은 별도 DOM이라 다른 손가락으로 동시에 누를 수 있습니다.
- 움직인 거리가 12px 미만이면 **탭**, 그 이상이면 **드래그**로 봅니다.
- 이벤트는 쌓아두기만 하고, 게임 루프가 `takeTap()`, `takeSkillKey()`로 꺼내 씁니다. 이벤트 콜백에서 게임 상태를 직접 바꾸지 않습니다.

## 9. 저장 (`save.ts`, `settings.ts`)

| 키 | 내용 | 쓰는 시점 | 지우는 시점 |
|---|---|---|---|
| `wallhero-save` | **체크포인트**: 스테이지 시작 상태 | 새 게임, 스테이지 클리어 | 덮어쓰기만 |
| `wallhero-session` | **세션**: 체크포인트 내용 + `phase`, `daysLeft`, 전투 스냅샷 | 준비 행동 직후, 전투 중 4초마다, 일시정지, `visibilitychange(hidden)`, `pagehide` | 스테이지 종료, 새 게임 |
| `wallhero-settings-v1` | 설정 | 설정을 바꿀 때 | - |

**버전과 마이그레이션 (저장 v2부터)**
- 모든 저장에 `version` 필드가 있습니다. 현재 `SAVE_VERSION = 5`.
  - v1 → v2: 버전 필드 도입
  - v2 → v3: `colony`(인원) 추가, 세션의 `daysLeft` → `prep { daysLeft, labor, laborMax, lootDone }`. 기존 진행에는 시작 인원(공병 4, 정찰병 2, 주민 6)이 들어감
  - v3 → v4: `farm`(농부 배치·밭·창고·식사·농사 레벨) 추가, `colony.reputation` 추가. 대기 주민 중 최대 4명을 감자·밀 농부로 옮기고 시작 식량(감자 50, 밀 90)을 줌
  - v4 → v5: `science`(서고 레벨·과학자·과학·표본) 추가. 서고 없이 시작
- 읽을 때 오래된 저장은 `MIGRATIONS[n]`(n → n+1 변환 함수)을 차례로 거쳐 최신 버전이 됩니다.
- 저장 구조를 바꿀 때 할 일:
  1. `SAVE_VERSION`을 올린다.
  2. `MIGRATIONS`에 "이전 버전 → 새 버전" 함수를 하나 추가한다. 새 필드에는 기본값을 채운다.
- 앱보다 **새로운 버전**의 저장은 읽지 않습니다. 다른 기기에서 업데이트된 앱으로 저장한 경우 등이에요.
- v1 시절 키(`wallhero-save-v1`, `wallhero-session-v1`)도 읽을 수 있습니다. 새 키로 저장할 때 옛 키는 지워집니다.
- 안드로이드 비유: Room 데이터베이스의 `Migration(1, 2)`와 같은 개념이에요.

**왜 둘로 나눴나:** 패배하면 "스테이지 처음부터"가 맞고, 앱을 닫았다 켜면 "그 순간부터"가 맞습니다. 목적이 다른 두 저장을 한 키에 섞으면, 패배한 순간이 저장되어 영원히 지는 상태로 이어질 수 있습니다.

**전투 스냅샷 (`World.snapshot()` / `restoreBattle()`)**
- 담는 것: 경과 시간, 웨이브별 생성 수·타이머, 종류별 남은 수, 처치·골드·레벨업·최고 콤보, 화염방사기 남은 시간, 쿨타임, 독늪, **적 전부**, 줍지 않은 보석의 경험치 합.
- 적은 객체 배열이 아니라 **평평한 숫자 배열** `[kind, x, y, hp, speed, kind, x, …]`로, 소수점 한 자리로 반올림해서 저장합니다. 적 200마리일 때 약 5KB입니다.
- 버리는 것: 투사체, 파티클, 헛것, 번쩍임. 순간적이라 없어도 티가 안 납니다.
- 복원 순서: `startBattle(stage)`로 웨이브를 다시 만든 뒤 → 스냅샷 값을 덮어쓰기 → 그리드를 다시 생성.
- `npm run sim -- --check-save`로 저장 → JSON → 복원 결과가 원본과 같은지 검사할 수 있습니다.

**안드로이드 비유:** `onSaveInstanceState`와 같은 역할입니다. 웹에서는 앱이 언제 종료될지 알려주지 않기 때문에, 화면이 숨겨지는 순간(`visibilitychange`)을 "마지막 기회"로 보고 저장합니다.

- `Hero.toData()` / `fromData()`로 직렬화합니다. 스킬 개수가 늘어나도 없는 항목은 기본값으로 채웁니다.
- 저장 구조가 크게 바뀌면 키를 `v2`로 올리고 변환 코드를 추가하세요.

## 9-1. 기기 기능 (`device.ts`)

| 기능 | API | 비고 |
|---|---|---|
| 진동 | `navigator.vibrate(pattern)` | Android Chrome 지원, iPhone Safari 미지원 (조용히 무시). 사용자가 화면을 한 번 터치한 뒤부터 동작 |
| 화면 꺼짐 방지 | `navigator.wakeLock.request('screen')` | HTTPS에서만. 앱이 백그라운드에 다녀오면 풀리므로 `visibilitychange`에서 다시 요청 |
| 배터리 절약 | `requestAnimationFrame`에서 33ms 미만 프레임을 건너뜀 | 시뮬레이션은 dt 기반이라 30fps에서도 같은 속도로 진행 |

## 10. PWA와 오프라인

```
npm run build
 ├ tsc (타입 검사)
 └ vite build
     ├ dist/index.html, dist/assets/index-[hash].js
     ├ public/ → dist/ (manifest, 아이콘)
     └ [wallhero-sw 플러그인] sw-template.js + 파일 목록 + 빌드 시각
                              → dist/sw.js
```

- **서비스 워커** (`sw.js`)
  - 설치될 때 게임 파일 전체를 캐시합니다.
  - 요청은 **캐시 우선**으로 처리하고, 캐시에 없으면 네트워크에서 가져옵니다.
  - 새 버전이 배포되면 캐시 이름(빌드 시각)이 바뀌어서 예전 캐시는 지워집니다. 업데이트는 **다음 실행부터** 반영됩니다.
- 서비스 워커는 **빌드된 버전에서만** 등록됩니다 (`import.meta.env.PROD`). 개발 중에는 캐시 때문에 헷갈리지 않습니다.
- 빌드 경로를 `base: './'`(상대 경로)로 설정해서 `/wallHero/` 같은 하위 경로에서도 동작합니다.
- 아이콘은 `scripts/make-icons.mjs`가 라이브러리 없이 PNG를 직접 생성합니다.

## 11. 배포 (`.github/workflows/deploy.yml`)

`main`에 push → GitHub Actions: `npm ci` → `npm run build` → `dist/`를 GitHub Pages에 배포.

- 최초 1회: 레포 **Settings → Pages → Source = GitHub Actions**
- 무료 계정은 public 레포에서만 Pages를 쓸 수 있습니다.

## 12. 실행 방법

```bash
npm install          # 최초 1회
npm run dev          # 개발 서버: http://localhost:5173
npm run build        # dist/ 생성
npm run preview      # 빌드 결과 확인: http://localhost:4173
npm run sim          # 밸런스 시뮬레이션 (13장 참고)
```

- **같은 Wi-Fi의 폰:** `npm run dev`의 `Network:` 주소로 접속하면 플레이할 수 있습니다. HTTP라서 앱 설치와 오프라인 실행은 안 됩니다.
- **폰에 설치:** GitHub Pages 주소(HTTPS)에서 "홈 화면에 추가".

## 13. 테스트 방법

### 밸런스 시뮬레이션 (`npm run sim`)

`scripts/sim.ts`가 `world.ts`를 Node에서 직접 실행합니다. esbuild로 묶은 뒤 바로 실행해요. 봇은 매 프레임 성벽에 가장 가까운 적을 조준해서 쓸 수 있는 스킬을 전부 쏩니다.

```bash
npm run sim                                    # 똑똑한 봇(강화+포탑 구매), 1~8스테이지, 3회
npm run sim -- --bot dumb                      # 강화·구매 안 하는 봇
npm run sim -- --from 12 --stages 15 --skills 3 --runs 1   # 후반 스트레스 테스트
npm run sim -- --check-save                    # 전투 중 저장→복원 검사
npm run sim -- --intel                         # 정찰병 수·레벨별 실종/정보 확보율, 레벨별 위험 확률표
npm run sim -- --farm                          # 농사·식량·평판 2년, 달별 표 (겨울에 굶지 않는지)
npm run sim -- --farm --policy potato --runs 200   # 정책 비교: mix|grain|potato|corn|none, --ratio 0.35 (농부 비율)
```

출력: 스테이지별 승패, 걸린 시간, 처치 수, 성벽, 동시 최대 적 수, 프레임당 로직 시간(평균/최악), 레벨, 정신력, 포탑 수.
**밸런스 수치를 바꾸면 sim을 돌려 이전 결과와 비교**하는 게 기본 흐름입니다.
sim의 봇은 인원(`Colony`)도 함께 돌립니다. 매달 사기·숙련·정찰을 처리하고, 똑똑한 봇은 매달 병사 훈련을 합니다. 출력에 사기와 연사 배율이 나와요.

**확률은 sim으로 검증합니다.** 브라우저에서 몇 번 눌러보는 것으로는 35% 같은 확률을 확인할 수 없어요. 예: 전리품 기습을 2만 번 시행 → 34.7%(기대 35%), 사망 17.5%(기대 17.5%).

**설계 의도를 숫자로 확인합니다.** 농사는 "한 작물 몰빵이 정답이 아니어야 한다"는 의도가 있었고, `--farm --policy`로 정책별 굶은 달·질병 수를 비교해 확인했습니다. 결과는 gameArchitecture 5-3장에 있어요. 첫 버전에서 sim이 "첫해 겨울 4달 굶주림"과 "자동 식단 때문에 생기는 억울한 펠라그라"를 잡아냈습니다 (decisions D39).

### 개발 서버 디버그 훅

`npm run dev`로 띄운 개발 서버에서만 `window.__game`으로 게임 객체에 접근할 수 있어요. 빌드(폰 배포)에는 포함되지 않습니다.
```js
__game.world.enemies.clear(); __game.world.remaining.fill(0)   // 다음 프레임에 전투 승리 → 달 마무리 화면
__game.farm.stock                                              // 창고 확인
```

### 헤드리스 브라우저 (개발 중 수동)

Chrome DevTools Protocol로 버튼 클릭, 탭, 키 입력, 새로고침(앱 종료 흉내)을 자동 실행했습니다. 콘솔 에러를 수집하고, `navigator.vibrate`를 가로채 진동 호출을 기록하고, 스크린샷을 찍었습니다 (`docs/screenshots/`). 이 스크립트는 레포에 포함하지 않았습니다.

## 14. 일부러 안 한 것 (오버엔지니어링 판단)

| 안 한 것 | 이유 | 필요해지는 시점 |
|---|---|---|
| ECS 프레임워크 | 적 4종이면 "데이터 표 + 풀"로 충분 | 유닛이 수십 종이고 능력 조합이 복잡해질 때 |
| WebGL / GPU 인스턴싱 | Canvas 2D로 60fps가 나옴 | 5,000마리 이상, 스프라이트 이미지 도입 |
| 고정 타임스텝 + 보간 | dt 상한만으로 충분 | 리플레이, 멀티플레이, 물리 |
| Web Worker로 로직 분리 | 로직이 1ms 이하 | 로직이 5ms를 넘을 때 |
| 길찾기(A*), 적끼리 밀어내기 | 장애물을 "부수기 + 감속"으로 정해서 필요 없음 | 미로형 장애물로 바꿀 때 |
| 이벤트 버스, DI 컨테이너 | 15개 파일에서는 직접 호출이 더 읽기 쉬움 | 시스템 간 결합이 늘어날 때 |
| 사운드·에셋 파이프라인 | 아직 에셋이 없음 | 소리·그림을 넣을 때 |
| 테스트 프레임워크 (Vitest 등) | `npm run sim`과 `--check-save`로 충분 | 규칙이 복잡해져 개별 함수 단위 검증이 필요할 때 |
| 투사체·파티클까지 저장 | 순간적이라 없어져도 티가 안 남 | - |
| 사운드 | 지하철 플레이 목표라 진동을 먼저 | 출시를 고려할 때 |

## 15. 앱으로 포팅

| 방법 | 결과 | 특징 |
|---|---|---|
| PWA (현재) | 홈 화면 아이콘 | 추가 작업 없음, 스토어 등록 불가 |
| **Capacitor** | Android 프로젝트 / APK | `dist/`를 앱 안에 포함해서 서버 없이 실행. Android Studio에서 빌드. 네이티브 기능 추가 가능 |
| TWA (Bubblewrap) | Play 스토어용 APK | 웹 주소를 감싸는 방식이라 호스팅이 계속 필요 |

Capacitor 흐름:
```bash
npm i @capacitor/core @capacitor/cli @capacitor/android
npx cap init wallHero com.example.wallhero --web-dir=dist
npx cap add android
npm run build && npx cap sync
npx cap open android      # Android Studio에서 Run
```
