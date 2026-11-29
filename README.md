# 🏰 wallHero

성벽 위의 영웅이 되어 **7일 동안 준비**하고, **직접 조준해서** 몰려오는 적을 막아내는 모바일 성벽 방어 게임.
TypeScript + Canvas 2D, 런타임 라이브러리 없이 만들었고, PWA로 폰에 설치해서 오프라인으로 플레이합니다.

<p>
  <img src="docs/screenshots/23-fortress-farm.png" width="30%" alt="요새 화면 (준비 단계)">
  <img src="docs/screenshots/04-battle.png" width="30%" alt="전투">
  <img src="docs/screenshots/06-dragon-hallucination.png" width="30%" alt="드래곤과 헛것">
</p>

## 특징

- **준비 단계 7일**: 수리, 바리케이드·가시밭, 포탑 설치, 휴식, 스킬 강화. 행동마다 시간이 흐릅니다.
- **직접 조준**: 스와이프로 조준경을 움직이고, 스킬 버튼으로 조준경에 발사합니다.
- **지상/공중 구분**: 공중 유닛은 장애물을 무시하고 포탑을 먼저 노립니다. 땅에 닿는 공격은 공중에 맞지 않습니다.
- **정신력과 헛것**: 정신력이 떨어지면 가짜 적이 보이고 조준이 흔들립니다.
- **수천 마리**: 오브젝트 풀, 공간 분할, 배치 렌더링으로 모바일 60fps를 목표로 합니다.
- **북방 요새 경영**: 공병·정찰병·농부 배치, 실제 농사 달력 기반 작물 4종(감자·밀·옥수수·쌀)과 각각의 질병, 식사 → 사기 → 평판 → 사람이 모이거나 떠남.
- **지하철 친화**: 앱을 그냥 닫아도 전투 중 그 순간부터 이어하기. 소리 대신 진동, 화면 꺼짐 방지, 배터리 절약 모드.
- **손맛**: 데미지 숫자, 피격 반짝임, 콤보, 스킬 범위 미리보기.

## 실행

```bash
npm install
npm run dev      # http://localhost:5173 (같은 Wi-Fi의 폰은 Network 주소로)
npm run build    # dist/ 로 빌드
npm run preview  # 빌드 결과 미리보기
npm run sim      # 밸런스 시뮬레이션 (봇이 스테이지를 플레이)
```

PC 조작: 방향키/WASD로 조준, 숫자 1~6으로 스킬, Esc로 일시정지.

## 폰에 설치 (오프라인 플레이)

1. 레포 **Settings → Pages → Source** 를 **GitHub Actions** 로 설정 (최초 1회)
2. `main`에 push → 자동 빌드·배포
3. 폰 Chrome에서 `https://<계정>.github.io/wallHero/` → 메뉴 → **홈 화면에 추가**
4. 한 번 실행한 뒤에는 비행기 모드에서도 실행됩니다

새 버전은 Wi-Fi에서 앱을 한 번 열었다 닫으면 다음 실행부터 반영됩니다.

## 문서

| 문서 | 내용 |
|---|---|
| [docs/decisions.md](docs/decisions.md) | 기획 과정에서 내린 결정과 그 이유 |
| [docs/gameArchitecture.md](docs/gameArchitecture.md) | 재미의 기둥, 게임 규칙과 수치 (전투, 인원, 농사, 평판, 성장) |
| [docs/techArchitecture.md](docs/techArchitecture.md) | 코드 구조, 최적화, 빌드·배포, 앱 포팅 |

## 코드 한눈에 보기

```
src/
  game.ts      게임 흐름(상태 머신) + 메인 루프
  world.ts     전투 시뮬레이션 (DOM 없음, Node에서도 실행 가능)
  prep.ts      준비 단계 7일 시간 시스템
  defs.ts      ★ 밸런스 수치는 전부 여기
  hero.ts      주인공 수치, 성장, 강화 선택지
  entities.ts  적·투사체 등 데이터 클래스
  render.ts    Canvas 렌더링
  ui.ts        버튼·모달 (DOM)
  input.ts     터치·키보드
  pool.ts      오브젝트 풀
  grid.ts      공간 분할 그리드
  colony.ts    요새의 사람들 (공병·정찰병·병사·평판)
  farm.ts      농사와 식사
  science.ts   서고·과학자·표본 (과학)
  calendar.ts  달력 (스테이지 1 = 3월)
  save.ts      체크포인트·세션 저장
  settings.ts  사용자 설정
  device.ts    진동, 화면 꺼짐 방지
scripts/
  sim.ts       밸런스 시뮬레이션 (npm run sim)
```
