# 에스테라 Godot 이식 진행 기록

## 재개 지점

**2026-12-23 · 3D-11까지 main 605c820 에 있고 공개 배포됨. 3D-12·13(시장·가계 다시 만들기, 경제 창)은 브랜치 `wt-bids`, 합치지 않음. 다음 할 일은 [HANDOFF](../HANDOFF.md)에 있다.**

**지도 검증은 반드시 백그라운드에서만 한다.** 사용자가 화면 회전으로 어지러움을 호소했다. Edge는 headless로, Godot 회전 검사는 창을 숨기고 최소화한 채 tools/terrain_sweep.gd의 화면에 연결하지 않은 SubViewport에서만 실행한다. 독립 시안의 화면 회전 검사나 벤치마크를 사용자 화면에서 실행하지 않는다.

실제 게임은 packages/atlas다. main 에 푸시하면 Pages로 공개 배포된다. 신규 캠페인 초기화는 packages/atlas/tools/start.mjs를 사용한다. 남은 일은 campaign.mjs --auto에서 6번 지역 무역회사의 3년 차 적자를 육로와 해상 매입·판매 및 미판매 손실로 나누어 추적하는 일이다.

독립 시안은 `packages/terrain3d/play.cmd`로 실행한다. 일반 실행은 시드 42 고정. 왼쪽 드래그 이동, 오른쪽 드래그 회전·기울기, 휠 확대, Home 복귀. 실제 게임은 [지난 기록](log/GODOT_2026-12-18_to_12-23.md)의 3D-03 참조.

확인하지 않은 것: MAP-16 · 여러 시드에서 확장 지도 생성과 교역로 연결, 지명 버튼 겹침. 모바일 전용 작업은 보류한다.

### 새 세션에서 시작하기

1. 이 문서와 [실행 안내](../packages/atlas/README.md)를 읽고 아래 명령으로 실제 파일을 확인한다. 체크리스트와 코드가 다르면 먼저 차이를 기록한다.
2. 기존 웹 게임의 마지막 배포 기준은 `ca1f715`이다. Pages는 `packages/atlas/dist`만 게시한다. 기존 클라이언트에는 미커밋 작업이 남아 있으므로 보존한다.
3. 서버와 브라우저는 세션이 끝나면 종료될 수 있다. 아래 실행 절차로 확인한다. 진행 중인 작업이 있으면 마지막 검증 지점부터 재개한다.

```powershell
git status --short
git log -1 --oneline
Get-ChildItem packages/atlas/game,packages/atlas/web,packages/atlas/tools
```

## 이식 방향과 코드 위치

Godot PC 화면은 기존 TypeScript 경제 시뮬레이션을 사용한다. 로컬 기본 지도는 시드 52이고 지역과 교역로 목록은 `packages/atlas/game/atlas.json`에 있다. 기존 7개 지역 저장본은 원래 교역망을 유지한다. 해상 에셋의 출처와 이용 조건은 README와 웹 페이지에 적었다.

사용자가 선택한 방식은 **Godot에서 기존 TypeScript 경제 엔진을 호출하는 웹 버전**이다. 기존 React 게임은 동작 비교용으로 남겨 둔다. GDScript나 C++로 경제 계산을 다시 작성하는 작업은 정해지지 않았다.

| 역할 | 파일과 동작 |
|---|---|
| 지도와 명령 | [atlas.gd](../packages/atlas/game/atlas.gd)가 지도를 그리고 `JavaScriptBridge`로 명령을 전달한다. [map.gdshader](../packages/atlas/game/map.gdshader)가 영토와 선택 영역을 표시한다. |
| 새 게임 | [geography.gd](../packages/atlas/game/geography.gd)가 지형과 도로를 생성한다. [world.worker.mjs](../packages/atlas/tools/world.worker.mjs)와 [paint.mjs](../packages/atlas/tools/paint.mjs)가 같은 시드로 초기 왕국과 인구를 읽고 지도 이미지를 만든다. |
| 경제 진행 | [economy.mjs](../packages/atlas/tools/economy.mjs)가 [sim.worker.ts](../packages/client/src/sim.worker.ts)에 명령을 보낸다. 워커가 [기존 시뮬레이션](../packages/sim/src/index.ts)을 실행하고, 화면용 요약이 Godot으로 돌아온다. 명령 규격은 [protocol.ts](../packages/client/src/protocol.ts)에 있다. |
| 화면 | [game/](../packages/atlas/game/)의 Godot 스크립트가 지도와 범례, 시간 조작, 지역·왕실 창을 처리한다. [web/](../packages/atlas/web/)은 웹 실행과 키보드 접근성을 맡는다. [bundle.mjs](../packages/atlas/tools/bundle.mjs)가 경제 코드와 워커를 묶는다. `dist/`는 빌드 결과라서 직접 편집하지 않는다. |
| 저장 | 동일 브라우저와 주소의 IndexedDB `estera-atlas` → `games` → `manual` 및 `monthly`를 사용한다. 자동 저장은 선택 사항이다. 이전 React의 `estera-save-v7`은 읽기만 한다. 새로고침하면 기본 지도가 열린다. 불러오기에서 원하는 저장본을 선택한다. |

## 관리 화면 대조와 남은 검증

완료한 작업 목록과 3D-10까지의 기록은 [지난 기록](log/GODOT_2026-12-18_to_12-23.md)에 있다.

### 관리 화면 대조

[창 목록](../packages/client/src/windowLayout.ts), [앱](../packages/client/src/App.tsx), [화면 연결](../packages/client/src/views/GameWindow.tsx) 기준이다. 위 순서는 제안이며 세부 화면 전체를 완료한 것으로 간주하지 않는다.

| React 창 | Godot에서 확인한 범위 | 남은 주요 기능 |
|---|---|---|
| map | 생성, 선택, 이동, 영토와 교역, 접경·직통로 구분, 지역 목록과 탐색 기록 | 터치 기기 검증 |
| region | 지역 요약, 인접 이동, 가계와 임금, 산업 손익과 가동·방식, 필요 연구 이동, 직장별 인구와 생산, 소유주 상세 | 직장별 상품 수량 원장 없음 |
| market | 지역·자국·세계 시세와 정렬, 가격·재고 추이, 수급 출처, 거래·운송과 전체 지역 비교, 상품별 생산·소비 건물과 최대 260주 추이 | 건물별 원료 소비량은 산업 화면과 같은 추정치 |
| construction | 건물 검색, 자국 수량별 착공과 증축, 공사 순서와 중지·재개, 손실 안내와 취소, 왕실·민간 공사와 일일 건설점, 수량별 수익 전망, 분류·정렬 | Edge에서 순서·저장 복원 검증 완료 |
| state | 현금, 국채와 신용 한도, 예산 상세와 정책 단계 비교, 투자법·세법·복지법, 왕국별 이해집단과 승인 요인과 세법별 예상액 | 법률별 장기 효과 |
| research | 연구 선택·중단, 선행·후속 기술과 해금 효과, 상태 필터와 검색, 연구 경로와 전체 연결도 | 실제 기기 조작 검증 |
| news | 자국·안 읽음·경보·전체 및 유형 필터, 더 보기, 검색과 관련 화면 이동, 회사 상세 | 분류는 연결된 화면 기준 |
| trends | 왕국별 월간 지표, 직종별 추이, 대륙 상품 통계, 건물·노동 통계와 기간 선택, 건설·재정·소유·생산성 비교 | 장기 기록 검증 |

지역과 관리 창은 함께 열고 이동할 수 있다. 뒤로 가기와 앞으로 가기에서 검색·정렬 및 스크롤을 복원한다. PC 언어 전환은 두 언어로 주요 화면을 확인했고 일부 도움말·알림과 과거 사건 원문은 한국어다.

### 남은 검증과 범위

- 시드 42 새 게임에서 연구와 금융가 자산 요건을 충족한 뒤 투자법과 세법을 검증했다. 확장 지도는 시드 52의 게임 내 1년을 검증했다. 여러 시드에서의 장기 균형은 미검증이다.
- 접경과 직통 교역로가 다를 수 있어 따로 표시한다. 교역 화살표는 운송 방향과 물량 크기를 보여 준다.
- 관리 기능은 기존 명령과 계산 함수를 재사용한다. 시드 42에서 구빈법 개정과 인쇄술 연구 중 90일에 복원한 게임의 365일차 예산·시장·연구·법률·통계가 연속 진행과 일치한다.

## 실행과 검증

저장소 루트의 PowerShell에서 실행한다. 로컬에 설치된 Godot 4.7.2 콘솔 경로를 예시로 썼다. 다른 환경에서는 동일 버전의 실행 파일과 웹 내보내기 템플릿을 준비한다. `.tmp/godot-web/web.zip`이 있으면 빌드 스크립트가 로컬 템플릿으로 사용한다. 평소에는 기본 지도를 교체하는 `-Seed` 옵션을 생략한다.

```powershell
$godot = '..\terraforming mars like\tools\godot\Godot_v4.7.2-stable_win64_console.exe'
.\packages\atlas\build.ps1 -Godot $godot
# 5207 포트에서 지도 서버가 실행되지 않은 경우에만 별도 터미널에서 실행
node packages/atlas/tools/serve.mjs
```

[로컬 지도](http://127.0.0.1:5207/)를 새로고침한다. 기본 시드 52에서 남부 습지를 선택하고 하루 진행 → 곡물 농장 건설 → 공사 중지·재개 → 4배속 → 정지 순서로 확인한다. 저장 테스트는 별도 브라우저 프로필에서 수행해 사용자 슬롯을 보존한다.

```powershell
& $godot --headless --path packages/atlas/game --script ../tools/ui_test.gd
node --import tsx --test packages/atlas/tools/management.test.mjs packages/atlas/tools/transit.test.mjs packages/atlas/tools/markets.test.mjs packages/atlas/tools/map.test.mjs packages/atlas/tools/campaign.test.mjs
node packages/atlas/tools/browser_test.mjs
node_modules\.bin\vitest.cmd run --dir packages packages/client/test/workerLoad.test.ts packages/sim/test/core/laws.test.ts
npm.cmd run typecheck -w @econ/client
```

브라우저 검사는 서버를 켠 상태에서 실행한다. 임시 프로필에서 지도·날짜·국고 복원과 모바일 너비의 시간 조작을 검사한다. 개별 관리 화면은 웹 빌드에서 추가로 확인한다.

## 작업 기록

### 2026-12-23 · 3D-11

**완료**

- 기록에서 빠져 있던 7일 계획을 적는다 (사용자 2026-12-23: 수요와 공급이 너무 자주 바뀌지 않게). `config.atlasTiers` 세계에서만 쓴다. packages/sim/src/market.ts에서 가계 소비 계획, 공장 원료 구매 계획, 무역회사 거래 목표를 7일마다 새로 정한다. labor.ts에서 채용·이직과 임금을 지역별 주 1회 바꾼다. 갱신일은 집단·건물·지역 id로 나눈다. 실제 소비·생산·배송과 가격, 해고·폐업은 매일이다. 수급은 최근 7일 기록을 함께 저장한다.
- 7일의 근거는 사용자 승인이다. 다른 주기와 비교한 실행 기록은 없다.
- 원격 main의 4fe7448·3d6392c·60591ed는 6d74cee 이전의 같은 작업을 GitHub 연결로 올린 것이라, 로컬 내용을 유지하고 이력만 합쳤다. 10지역 지도 코드(EXPANDED_REGIONS)는 14지역으로 대체됐다.
- 돈 이동 줄 표(ratchet.test.ts)를 해상 거래와 무역회사 성장에 맞게 고쳤다. 클라이언트 8개 파일은 Prettier 형식만 고쳤다.

**검증**

- typecheck와 형식 검사 통과. sim 시험은 표를 고친 뒤 전부 통과. Atlas Node 46건 통과. 클라이언트 158건 중 157건 통과 (tailor 그림 누락 1건은 그대로).
- 시드 52 Atlas 세계 920일을 날마다 확인했다. 화폐 어긋남은 총량의 최대 3.1e-15, 503일째 저장본을 이어 돌린 결과는 원본과 같다. Godot 화면은 이번에 다시 확인하지 않았다.

**남은 문제와 다음 한 가지**

- 3D-10과 같다. 6번 지역 무역회사의 3년 차 적자를 추적한다.

### 2026-12-23 · 3D-12 (wt-bids)

**완료**

- 시장을 두 번 입찰로 바꿨다 (규칙 DESIGN 6장 "입찰 시장", 근거 DECISIONS 7-67). 모든 상품이 입찰을 쓴다. 앞에는 철광석·철·공구·해상 운송이 빠져 있었다.
- 생필품 배분법(가계 먼저 0~100%)과 가격 변동폭법(하루 ±0~50%)을 나눴다. 명령은 setAllocationLaw와 setPriceBand. 옛 저장본의 가격 범위는 변동폭법으로 옮긴다 (allocation.ts splitOldLaw). 옛 경매식은 배분율 0, 우선 배분은 100과 같다.
- 화면: allocation_law.gd가 막대 하나짜리 법 카드로 두 법에 함께 쓰인다. 지역 시장 설명은 어제 가격 → 오늘 평균 체결가.

**남은 문제와 다음 한 가지**

- 2단계: 공장이 원료와 생산품을 1주일치까지 보유한다.

### 2026-12-23 · 3D-13 (wt-bids)

**완료**

- 왕실 창에 경제 쪽을 넣었다 (E, game/economy.gd, 자료는 tools/structure.mjs). 왕국 선택, 총생산·임금 일자리·일손 충원, 산업별 일하는 사람과 부가가치 고리, 산업과 건물 줄, 상품 수급. 건물이나 상품을 누르면 통계로 간다. 정치 창의 부품과 색을 그대로 쓴다.
- 부가가치는 어제 매출에서 원료비를 뺀 값이다. 소작은 수확을 시장 가격으로, 정부는 지급한 임금으로 센다.
- 웹 빌드가 자기 체크아웃의 sim을 쓰게 했다 (tools/bundle.mjs). 작업 폴더에서는 node_modules가 main을 가리켜, 옛 sim과 새 시작 세계가 섞이고 하루 진행이 멈췄다. main에서는 생기지 않았다.

**검증**

- Atlas Node 49건, Godot 화면 시험 실패 0, 헤드리스 Edge에서 기본 흐름과 경제 창 (한국어·영어).

**남은 문제와 다음 한 가지**

- 가계 새 규칙(DECISIONS 7-68)에서 2년째 노동자 식량 부족의 원인을 찾는다.

### 2026-12-23 · 3D-14 (wt-bids)

**완료**

- 지역 창 인구에 교육 탭을 넣었다 (game/population.gd, 자료는 tools/population.mjs). 학교 정원, 과정마다 졸업자 비율·수, 한 해 졸업자, 그 자격이 필요한 일자리.
- 연구 창과 통계의 문해력을 고등·기초 졸업자 비율로, 일터의 문해력을 기초 졸업 비율로 바꿨다.

### 세션을 마칠 때

맨 위 재개 지점에 날짜, 작업 번호, 완료·진행 중·보류 상태, 다음 행동 한 가지를 적는다. 작업 기록에 변경 파일과 실제로 실행한 검증 결과를 추가한다. 중간에 멈춘 경우 재현 순서와 실패 원인, 아직 확인하지 않은 내용을 남긴다. 커밋했다면 해당 해시를 적고, 미커밋 작업이라면 새 파일을 포함한 위치를 남긴다.
