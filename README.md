# wallHero

성벽 위의 영웅이 몰려오는 적을 막아내는 모바일 성벽 방어 게임 (TypeScript + Canvas, PWA).

기획 내용은 [DESIGN.md](DESIGN.md)를 참고하세요.

## 실행

```bash
npm install
npm run dev      # 개발 서버 (같은 Wi-Fi의 폰에서도 접속 가능)
npm run build    # dist/ 폴더로 빌드
npm run preview  # 빌드 결과 미리보기
```

PC 조작: 방향키/WASD로 조준, 숫자 1~6으로 스킬, Esc로 일시정지.

## 폰에 설치 (GitHub Pages + PWA)

1. GitHub 레포 **Settings → Pages → Source** 를 **GitHub Actions** 로 설정 (최초 1회)
2. `main` 브랜치에 push 하면 `.github/workflows/deploy.yml` 이 자동으로 빌드·배포
3. 폰 Chrome에서 `https://<계정>.github.io/wallHero/` 접속 → 메뉴 → **홈 화면에 추가**
4. 이후 비행기 모드에서도 실행됨 (서비스 워커가 게임 파일을 캐시)

새 버전을 올린 뒤에는 Wi-Fi에서 앱을 한 번 열었다 닫으면 다음 실행부터 반영됩니다.

## 코드 구조

| 파일 | 역할 |
|---|---|
| `src/game.ts` | 게임 흐름(타이틀→브리핑→준비→전투→결과), 메인 루프 |
| `src/world.ts` | 전투 시뮬레이션: 적 이동, 포탑, 투사체, 스킬, 보상, 헛것 |
| `src/defs.ts` | **밸런스 데이터** (적·스킬·포탑·장애물·스테이지 수치) |
| `src/hero.ts` | 주인공 수치(마나·스태미나·정신력), 성장, 강화 선택지 |
| `src/prep.ts` | 준비 단계 7일 시간 시스템과 행동 목록 |
| `src/render.ts` | Canvas 렌더링 (같은 종류 적을 한 번에 그리는 배치 렌더링) |
| `src/ui.ts` | 하단 버튼, 모달, 토스트 (DOM) |
| `src/input.ts` | 터치 스와이프·탭, 키보드 입력 |
| `src/pool.ts` | 오브젝트 풀 (GC 렉 방지) |
| `src/grid.ts` | 공간 분할 그리드 (근처 적 빠르게 찾기) |
| `src/save.ts` | localStorage 저장/불러오기 |
| `sw-template.js` | 서비스 워커 (빌드 시 `dist/sw.js` 생성) |
| `scripts/make-icons.mjs` | 앱 아이콘 PNG 생성 |
