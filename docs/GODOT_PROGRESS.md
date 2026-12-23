# 에스테라 Godot 이식 진행 기록

## 재개 지점

2026-12-24 · PC 게임 UI를 기존의 87.5%로 줄였다. 다음 UI 검증은 좁은 화면의 기술창에서 긴 기술명과 해금 설명이 과도하게 줄바꿈되는 문제를 확인하는 일이다.

2026-12-24 · [Godot 스프라이트 도감](SPRITE_CATALOG.html)에서 지형 6종과 시설·상품·UI 22종을 포함한 90칸을 확인할 수 있다. 12월 23일의 지역 그림 과제는 완료했다. 다음 한 가지는 등급 정보가 없는 공사·소유 목록에도 역참과 증기 철도를 구분할 정보를 제공할지 검토하는 일이다.

2026-12-23 · [Godot 렌더링 계획과 결과](GODOT_RENDER_PLAN.md). 지도 다시 그리기와 교역로 갱신을 줄였다. 12×8 숲 분할은 웹 실험에서 드로우 콜이 늘어 채택하지 않았다. 다음 성능 검증은 시간 진행 중 교역 지도에서 프레임별 CPU 시간과 게임 상태 수신 빈도를 함께 측정하는 일이다.

2026-12-23 · 교체 전 스프라이트 점검에서 시드 52의 지역별 그림과 건물·상품 대체 내역을 정리했다. 기존 경제 검증 계획은 유지한다.

**2026-12-23 · 3D-10 · 시작 국영 부두·운송료 정산 확인 및 기술창 해금 표시 개선. main 에 커밋, 원격 이력 병합 (3D-11)**

**지도 검증은 반드시 백그라운드에서만 한다.** 사용자가 화면 회전으로 어지러움을 호소했다. Edge는 headless로, Godot 회전 검사는 창을 숨기고 최소화한 채 tools/terrain_sweep.gd의 화면에 연결하지 않은 SubViewport에서만 실행한다. 독립 시안의 화면 회전 검사나 벤치마크를 사용자 화면에서 실행하지 않는다.

실제 게임은 packages/atlas다. 3D-04 커밋은 6d74cee이고 3D-05~11은 그다음 커밋이다. main 에 푸시하면 Pages로 공개 배포된다. 신규 캠페인 초기화는 packages/atlas/tools/start.mjs를 사용한다. 다음 한 가지는 campaign.mjs --auto에서 6번 지역 무역회사의 3년 차 적자를 육로와 해상 매입·판매 및 미판매 손실로 나누어 추적하는 일이다.

독립 시안은 `packages/terrain3d/play.cmd`로 실행한다. 일반 실행은 시드 42 고정. 왼쪽 드래그 이동, 오른쪽 드래그 회전·기울기, 휠 확대, Home 복귀. 실제 게임은 아래 3D-03 기록 참조.

**2026-12-21 · PC-28~45 및 MAP-08~15 공개 배포 완료 · 3d6392c · 공개 Edge 검증 통과**

다음 작업은 MAP-16 · 여러 시드에서 확장 지도 생성과 교역로 연결, 지명 버튼 겹침을 검증하고 문제 사례를 고친다. 모바일 전용 작업은 보류한다. GitHub 연결로 원격 main에 직접 반영해 로컬 HEAD는 2f0ad20에 남아 있다. 다음 작업 전 원격과 대조하고 이미 게시한 변경과 기존 클라이언트 미커밋 작업을 구분한다.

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

Godot PC 화면은 기존 TypeScript 경제 시뮬레이션을 사용한다. 로컬 기본 지도는 시드 52의 지역 10곳과 교역로 17개다. 기존 7개 지역 저장본은 원래 교역망을 유지한다. 해상 에셋의 출처와 이용 조건은 README와 웹 페이지에 적었다.

사용자가 선택한 방식은 **Godot에서 기존 TypeScript 경제 엔진을 호출하는 웹 버전**이다. 기존 React 게임은 동작 비교용으로 남겨 둔다. GDScript나 C++로 경제 계산을 다시 작성하는 작업은 정해지지 않았다.

| 역할 | 파일과 동작 |
|---|---|
| 지도와 명령 | [atlas.gd](../packages/atlas/game/atlas.gd)가 지도를 그리고 `JavaScriptBridge`로 명령을 전달한다. [map.gdshader](../packages/atlas/game/map.gdshader)가 영토와 선택 영역을 표시한다. |
| 새 게임 | [geography.gd](../packages/atlas/game/geography.gd)가 지형과 도로를 생성한다. [world.worker.mjs](../packages/atlas/tools/world.worker.mjs)와 [paint.mjs](../packages/atlas/tools/paint.mjs)가 같은 시드로 초기 왕국과 인구를 읽고 지도 이미지를 만든다. |
| 경제 진행 | [economy.mjs](../packages/atlas/tools/economy.mjs)가 [sim.worker.ts](../packages/client/src/sim.worker.ts)에 명령을 보낸다. 워커가 [기존 시뮬레이션](../packages/sim/src/index.ts)을 실행하고, 화면용 요약이 Godot으로 돌아온다. 명령 규격은 [protocol.ts](../packages/client/src/protocol.ts)에 있다. |
| 화면 | [game/](../packages/atlas/game/)의 Godot 스크립트가 지도와 범례, 시간 조작, 지역·왕실 창을 처리한다. [web/](../packages/atlas/web/)은 웹 실행과 키보드 접근성을 맡는다. [bundle.mjs](../packages/atlas/tools/bundle.mjs)가 경제 코드와 워커를 묶는다. `dist/`는 빌드 결과라서 직접 편집하지 않는다. |
| 저장 | 동일 브라우저와 주소의 IndexedDB `estera-atlas` → `games` → `manual` 및 `monthly`를 사용한다. 자동 저장은 선택 사항이다. 이전 React의 `estera-save-v7`은 읽기만 한다. 새로고침하면 기본 지도가 열린다. 불러오기에서 원하는 저장본을 선택한다. |

## 작업 순서

체크는 구현과 검증이 끝난 항목에만 한다. UI-02 이후는 제안 순서이며 사용자가 변경할 수 있다.

- [x] MAP-01 · Godot 웹 빌드, 이동·확대·지역 선택, 지형·영토·교역 보기
- [x] MAP-02 · 시드별 대륙과 3개 왕국 생성. 새 게임은 10개 지역과 17개 교역로, 이전 저장은 7개 지역과 9개 교역로
- [x] SIM-01 · 실제 경제 워커 연결, 시간 진행과 지역별 인구·가격·수요·공급 표시
- [x] SIM-02 · 자국 건설과 공사 중지·재개, 지도 위 공사 진척도
- [x] SIM-03 · 수동 저장 및 동일·다른 시드에서 날짜와 시각까지 복원
- [x] UI-01 · 하단 시간 버튼 6개 이식
- [x] UI-02 · 날짜와 시각 표시 이식
- [x] UI-03 · 왕실 이름과 보유 자금 표시 이식
- [x] UI-04 · 저장·불러오기 버튼과 결과 알림 이식
- [x] UI-05 · 지형·영토·교역 전환 버튼 이식
- [x] UI-06 · 확대·축소·전체 지도 버튼 이식
- [x] UI-07 · 새 게임 버튼과 생성 진행 표시 이식
- [x] UI-08 · 한글 글꼴의 웹 배포 조건과 렌더링을 확인한 후 지명 표시 이식
- [x] UI-09 · 지역명·왕국·인구·인접 지역 표시 이식
- [x] UI-10 · 상품 선택과 가격·공급·수요 표시 이식
- [x] UI-11 · 건설 선택과 비용·진척도, 중지·재개 이식
- [x] UI-12 · 투자법 선택과 잠금·개정 상태 이식
- [x] MAP-03 · 실제 교역 화물의 방향과 수량 표시
- [x] QA-01 · Godot 지도와 지역 창 회귀 테스트를 저장소에 추가
- [x] MGMT-01 · 기존 React 관리 화면과 이식 범위 대조
- [x] MGMT-02 · 연구 목록·선행 기술·진척과 시작·중단
- [x] MGMT-03 · 왕실 전체 공사 목록과 위치 이동
- [x] MGMT-04 · 예산 수입·지출 및 조절
- [x] MGMT-05 · 왕실 소식과 발생 지역 이동
- [x] MGMT-06 · 세법·투자법·복지법의 조건과 개정·취소
- [x] MGMT-07 · 시장에서 상품별 지역 가격과 수급 비교
- [x] MGMT-08 · 지역의 인구 계층과 생활수준
- [x] MGMT-09 · 지역 산업별 건물 손익과 가동·생산 방식 관리
- [x] MGMT-10 · 왕국별 경제·생활·재정 지표 추이
- [x] QA-02 · 관리 화면 회귀 검사와 작은 화면 점검
- [x] MGMT-11 · 건설 수량·취소·비용 안내
- [x] MGMT-12 · 왕실 소식 필터·읽음과 관련 화면 연결
- [x] UI-13 · 지도 조작 배치·알림을 Godot 뷰포트로 통합
- [x] UI-14 · 왕관·나침반·지도 범례 이식
- [x] QA-03 · 웹 배포 빌드와 브라우저 회귀 검사
- [x] MGMT-13 · 지역 시장 상품 가격 추이
- [x] MGMT-14 · 지역 시장 재고 추이
- [x] UI-15 · 선택 목록과 패널의 Esc 닫기 순서
- [x] UI-16 · 지역 상세 탭과 닫기 버튼 고정
- [x] MGMT-15 · 왕실 정치와 이해집단
- [x] MGMT-16 · 연구 선후 관계 탐색
- [x] MGMT-17 · 연구 상태별 필터
- [x] MGMT-18 · 산업 생산 방식에서 필요 연구 열기
- [x] MGMT-19 · 건설 목록에서 잠긴 건물의 연구 열기
- [x] MGMT-20 · 지역 인구의 직종별 임금과 실업률
- [x] MGMT-21 · 가계 소득과 지출 상세
- [x] MGMT-22 · 상품별 공급·수요 출처
- [x] MGMT-23 · 지역별 상품 거래와 수송량
- [x] MGMT-24 · 산업 건물별 투입·산출 내역
- [x] MGMT-25 · 직장별 종사자와 생활수준
- [x] MGMT-26 · 시장 지역·자국·세계 범위 선택
- [x] MGMT-27 · 시장 상품 시세표와 정렬
- [x] MAP-04 · 지도 경계와 교역로 연결 관계 대조
- [x] MAP-05 · 교역로와 지리적 경계 구분 표시
- [x] MAP-06 · 화면 밖 지역으로 바로 이동
- [x] MAP-07 · 지역 이동과 확대 상태의 지도 탐색 기록
- [x] QA-04 · 지도 탐색과 복원 동작 자동 검사
- [x] MGMT-28 · 연구 완료 알림과 자동 정지
- [x] MGMT-29 · 위험 알림과 자동 정지 설정
- [x] MGMT-30 · 왕실 주간 예산 항목 상세
- [x] MGMT-31 · 예산 상세에서 건물과 지역 이동
- [x] MGMT-32 · 왕실 건물 증축과 공사 수량
- [x] MGMT-33 · 왕실 생산 건물 가동률
- [x] MGMT-34 · 왕실 건물 민영화 설정
- [x] MGMT-35 · 철거 대기·취소와 회수 예상량
- [x] MGMT-36 · 왕실 공사의 실제 진척·병목 표시
- [x] MGMT-37 · 공사에서 증축 대상 건물로 이동
- [x] QA-05 · 배포 전 Godot 스크립트와 UI 검사
- [x] QA-06 · 실제 브라우저의 관리 명령과 저장 회귀
- [x] MGMT-38 · 예산 단계 비교와 신용 한도
- [x] MGMT-39 · 예산 상세의 세법별 예상액
- [x] MGMT-40 · 기술명과 연구 효과 검색
- [x] MGMT-41 · 건물명·필요 기술과 시장 상품명 검색
- [x] MGMT-42 · 소식 검색
- [x] MGMT-43 · 상품별 생산자
- [x] MGMT-44 · 시장 장기 추이
- [x] MGMT-45 · 소식의 회사 상세
- [x] MGMT-46 · 소유주 상세
- [x] MGMT-47 · 지역 직종별 소비와 직장별 충족률
- [x] MGMT-48 · 건설 후 수익 전망
- [x] QA-07 · 웹 검색과 건설 전망 검증
- [x] MGMT-49 · 목표 기술의 연구 경로
- [x] MGMT-50 · 직종·상품 월별 통계
- [x] QA-08 · 월별 통계의 데스크톱·모바일 검증
- [x] UI-17 · 지역·연구·예산·인구·산업 삽화와 수치 요약

- [x] UI-18 · 왕실과 시장의 글자 밀도 완화

- [x] UI-19 · 예산과 시장 구성 그래프

- [x] UI-20 · 산업 생산과 종사자

- [x] UI-21 · 수익 전망과 시설의 비용 시각화

- [x] UI-22 · 가계 수지와 임금

- [x] UI-23 · 예산 항목과 세법 비교

- [x] UI-24 · 마우스와 터치 도움말

- [x] UI-25 · 정치 집단별 승인도와 법안별 반응

- [x] UI-26 · 공사 배정과 진행 상태 도움말
- [x] MGMT-51·52 · 공사 분류와 정렬, 원료 소비 건물
- [x] MGMT-53~55 · 소식 유형, 건물·노동 월별 통계, 전체 기술 연결도
- [x] SAVE-01 · 월별 자동 저장과 이전 웹 저장 불러오기
- [x] NAV-01 · 지역 상세 탐색 기록과 이전 화면 버튼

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

| 날짜 | 작업 | 결과와 근거 |
|---|---|---|
| 2026-12-24 | 게임 UI 크기 조정 | 가로 1024 CSS px 이상은 87.5%, 660 이하에서는 기존 크기를 유지한다. 중간 너비는 선형 보간하고 브라우저가 쓰는 버튼 위치도 같이 보정했다. Godot UI 검사와 웹 빌드 통과. Edge headless 1280×800에서 상단 탭 높이 35px, 수급·건설 클릭과 기술창 열기를 확인했다. 너비 390에서 탭 높이 52px 유지, 2배 픽셀 비율은 UI 테스트로 검증했다. |
| 2026-12-24 | 지형별 지역 그림 및 전용 아이콘 28종 | 번호 기반 지역 슬롯 7개와 시설 별칭을 제거했다. 상세·목적지·시장 비교에 같은 지형 키를 사용한다. 원본과 프롬프트는 packages/atlas/tools/art에 있다. Godot UI 실패 0, 지역 테스트 2개 및 웹 빌드 통과. Edge headless에서 시드 52의 11번 삼림과 14번 산맥을 확인했고 도감 90개·신규 28개·지역 6개 필터와 강변 검색을 검증했다. 강변은 이 시드에 없어 UI 테스트에서 확인했다. |
| 2026-12-23 | Godot 지도 갱신 최적화 | 시드 52 정지 교역 지도 120프레임에서 2D 다시 그리기 120→0, 교역로 셰이더 값 전달 26,640→0. 투영 좌표를 재사용하고 운송 시각 갱신을 분리했다. render_test.gd 및 UI 검사 실패 0, 웹 빌드 성공. 최종 headless Edge에서 확대·지역 선택·교역/수급 전환·창 너비 변경 확인. 12×8 숲 분할의 1배/4배 드로우 콜은 232→660, 175→325로 늘어 기존 방식 유지. 실기 GPU 시간과 진행 중 CPU 비용은 미측정이다. |
| 2026-12-23 | 지도 노드와 숲 분할 검토 | Godot 4.7.2 헤드리스, 시드 52, 1280×800 기본 중심·각도. terrain 하위 트리 46개(교역로 부모 포함 38개), 웹 기본 UI를 수동 연결한 Atlas 559개(브라우저 데이터 주입 전). 나무 5,238그루를 MultiMesh 두 개로 표시한다. forest 입력 원점의 카메라 투영 결과 1·2·4배 화면 안 5,238·2,784·572개. 120×72 월드를 12×8로 나누고 각 칸의 투영점 경계를 월드 2단위만큼 확장해 화면과 겹치는 칸을 합산하면 5,238·3,663·1,878개다. 실제 GPU 컬링·그림자·FPS는 미측정이다. |
| 2026-12-23 | 스프라이트 용도 조사 | 시트 72칸과 건물·상품·직종·지역 65개 ID를 정적으로 대조했다. 전용 칸이 없는 11개 중 11~14번 지역은 상세창에서 앞 그림을 반복하고 목록·목적지에서 누락된다. 게임과 원본 그림은 변경하지 않았다. |
| 2026-12-18 | MAP-01~02 | Edge에서 연속 새 게임 두 번으로 지도와 왕국 배치가 달라지는 것을 확인했다. 기본 지도의 9개 도로는 양 끝이 도시와 일치했고 바다를 지나는 표본이 없었다. |
| 2026-12-18 | SIM-01~03 (체크리스트에서 복원한 요약) | 경제 워커, 지역 통계, 건설 진척과 중지·재개, 동일·다른 시드의 날짜와 시각 복원 완료. 문서 인코딩 오류로 이전 검증 기록의 세부 수치와 시작 명령 원문은 대조하지 못했다. |
| 2026-12-18 | 인수인계 | 전용 진행 문서와 진입 링크를 만들었다. UI-01은 착수 전이다. |
| 2026-12-18 | UI-01 | 미추적 packages/atlas 아래 game/atlas.gd, game/time_controls.gd, tools/economy.mjs, web/index.html, web/economy.css의 기존 구현을 확인했다. time_controls.gd에서 휠 전달을 막고 web/atlas.css에서 캔버스 최대 크기를 제한했다. Godot 4.7.2 Web 내보내기와 워커 별도 번들 성공. Edge 별도 프로필 1366×800과 360×800에서 6개 버튼, 배속 선택, 10배속 중 정지 명령 직후 stepOnce 1회, 정지 유지, 지역 선택·지도 위치·확대율 유지와 버튼 위 휠을 확인했다. Enter로 22일→23일, 새 게임·복원 중 잠금과 완료 후 정지, 다른 시드에서 23일 복원을 확인했다. workerLoad.test.ts 3개 통과. 실제 터치 기기와 스크린 리더는 미검증이다. |
| 2026-12-18 | UI-02 | 미추적 packages/atlas 아래 game/atlas.gd, game/time_controls.gd, tools/economy.mjs, web/economy.css 변경. Godot에서 30일·12개월 달력을 계산하고 한글 날짜를 그린다. Godot 4.7.2 웹 내보내기와 번들 성공. Edge 별도 프로필에서 calendar 명령에 29·30·359·360일을 넣어 월말·연말 경계를 확인했다. 실제 워커로 하루 진행, 1배속과 정지, 같은 시드 및 새 게임 후 다른 시드에서 시간 단위 복원을 검증했다. 1366×800과 360×800 화면을 확인했다. 한글 시스템 글꼴이 없는 환경은 미검증이다. |
| 2026-12-18 | UI-03 | 미추적 packages/atlas의 game/{atlas,time_controls}.gd, game/fonts, web/economy.css, tools/economy.mjs, build.ps1, README.md 변경. 나눔고딕 Bold와 OFL 원문 포함, ƒ는 Godot 보조 글꼴로 확인. Edge에서 건설 전후 ƒ11,092,119→ƒ11,071,425, 다른 시드에서 복원, 360px에서 음수와 긴 금액의 표시·반올림 확인. 새 시드에서도 왕실명은 에스테라 왕실이었다. |
| 2026-12-18 | UI-04·UI-05·UI-06·UI-07 | 미추적 packages/atlas의 game/{atlas,map_controls}.gd, tools/economy.mjs, web/{index.html,hud.css,atlas.js} 변경. Edge에서 포인터로 영토→교역→지형, 100→130→100%, 전체 지도, 저장·복원 알림, 새 게임 생성 문구와 다른 시드 복원을 확인했다. 360px에서 지명이 확대 버튼과 겹치며 알림이 전체 지도 버튼을 덮는 문제를 발견했다. |
| 2026-12-18 | UI-08 | 미추적 packages/atlas의 game/{atlas,map_controls}.gd, web/{hud.css,atlas.js} 변경. 나눔고딕과 왕국별 문장을 적용했다. Edge에서 기본 7개 지명과 남부 습지 선택, 확대·축소, 새 시드 및 복원을 검증했다. 360px에서 동부 삼림을 확대 버튼 왼쪽으로 옮기고 결과 알림을 상단에 배치했다. |
| 2026-12-18 | UI-09·UI-10·UI-11·UI-12 | 미추적 packages/atlas의 game/{region_panel,atlas,time_controls}.gd, tools/economy.mjs, web/{index.html,atlas.js,economy.css} 변경. Edge에서 남부 습지 인구·레벨, 곡물→섬유, 농장 착공·중지·재개와 진척 7%, 강변 평야로 이동 및 외국 명령 숨김, 360px 배치 확인. 기본 투자법 잠금 확인 후 별도 테스트 저장본에 upper와 printing을 설정해 귀족만으로 개정 시작·취소·재신청·180일 후 완료를 확인했다. Vitest가 .tmp 복사본까지 수집해 한 번 실패해 --dir packages로 범위를 지정했고 워커·법 테스트 7개가 통과했다. |
| 2026-12-18 | MAP-03 | 미추적 packages/atlas의 tools/{transit,economy}.mjs, game/{atlas,region_panel}.gd, web/atlas.js 변경. Edge에서 시드 42의 7일차에 3→1·2·6, 5→4, 7→6 배송을 확인하고 저장·하루 진행·복원 후 경로별 상품 수량을 비교했다. 무역소 정보가 없거나 도착 후 재판매 중인 화물은 제외한다. 화살표 위치는 진행률을 나타내지 않는다. |
| 2026-12-18 | QA-01 | packages/atlas/tools/ui_test.gd와 transit.test.mjs를 추가하고 README에 실행 절차를 기록했다. Godot 헤드리스에서 날짜·자금·지역 창·잠금·명령 검사 실패 0개, Node 화물 집계 테스트 1개 통과. 샌드박스에서 시스템 루트 인증서 저장소 읽기 오류가 출력되지만 로컬 테스트와 Web 내보내기는 정상 종료했다. |
| 2026-12-18 | MGMT-01 | WindowId 8개와 App.tsx 및 GameWindow.tsx의 연결을 대조하고 관리 화면 표를 추가했다. 다음 순서는 투자법의 연구 조건을 직접 확인할 수 있도록 연구부터 제안했다. |
| 2026-12-18 | MGMT-02·MGMT-03·MGMT-04·MGMT-05 | 미추적 packages/atlas의 game/{atlas,map_controls,management}.gd, tools/{economy,management}.mjs, web/{index.html,atlas.js,hud.css} 변경. Edge에서 제분과 염장 143점 누적·중지·재개, 곡물 농장 2건의 순서 교환과 중지·재개, 세금 4단계 적용 확인. 저장 복원 후 연구와 예산 유지. 공사 소식의 지역 보기와 360px 표시를 확인했다. 좁은 화면에서 복원 알림이 4초간 탭을 덮는다. |
| 2026-12-18 | MGMT-06 | 미추적 packages/atlas/game/{atlas,management,time_controls,region_panel}.gd, web/{atlas.js,hud.css}, tools/management.mjs 변경. 왕실 법률에서 세법·투자법·복지법과 요구 비율을 보여 준다. Edge에서 투자법→인쇄술 연구 이동, 구빈법 개정 180일 표시와 취소, 320px 배치를 확인했다. 선택 탭 대비와 좁은 화면 알림 위치를 조정했다. 세법은 기본 시드에서 잠겨 개정 미검증. |
| 2026-12-18 | MGMT-07·MGMT-08 | 미추적 packages/atlas의 game/region_panel.gd, tools/economy.mjs 변경. Edge에서 남부 습지 시장 비교, 곡물→섬유 가격·수급 갱신과 강변 평야 이동을 확인했다. 320×670에서 인구 계층, 생활수준, 식량과 소비 충족률, 1인당 소득 표시를 확인했다. |
| 2026-12-18 | MGMT-09 | 미추적 packages/atlas의 game/{atlas,industry,region_panel}.gd와 tools/{economy,management}.mjs 변경. Edge에서 남부 습지 민간 농장 손익과 100% 저택 지분, 왕실 농장 완공 후 500자리→가동 중지 0자리→재개 500자리, 기술이 필요한 두 방식의 잠금을 확인했다. 해금 후 방식 변경은 회귀 검사에 포함할 예정이다. |
| 2026-12-18 | MGMT-10 | 미추적 packages/atlas/game/{management,trends}.gd와 tools/{management,economy}.mjs 변경. Edge에서 첫 기록 전 안내를 확인한 뒤 10배속으로 95일 이상 진행해 3개월의 GDP와 실업 인구 비율을 확인했다. 320px에서 두 창이 열리면 뒤 창이 일부 보인다. |
| 2026-12-18 | QA-02 | 미추적 packages/atlas의 tools/{management.test.mjs,ui_test.gd}, game/{atlas,map_controls,region_panel}.gd, README.md 변경. Node 2개 및 Godot 헤드리스 검사 통과. 테스트 세계에서 인쇄술 해금 후 행정청 생산 방식 변경 확인. Edge 320×680에서 왕실과 지역 창을 교대로 표시하고 810×690에서 두 창을 나란히 확인했다. 알림과 지역 창 상단을 분리했다. |
| 2026-12-18 | MGMT-11 | 미추적 packages/atlas/game/{region_panel,management}.gd, tools/{management,economy}.mjs와 tools/ui_test.gd 변경. 수량·예상 공사비·무역소 예치금을 구분했다. Edge 남부 습지 곡물 농장 2건 발주 후 각각 7%, 취소 시 ƒ27,249 손실 표시, 유지 시 두 ID 보존 및 확정 후 선택한 한 건만 제거됨을 확인했다. |
| 2026-12-18 | MGMT-12 | 미추적 packages/atlas의 game/{atlas,industry,management}.gd, tools/{economy,management,management.test}.mjs 변경. 기존 ownNewsFilter와 eventDestination 사용. Edge 소식 3건 모두 읽음, 안 읽음 0건, 전체 3건, 지역 보기 확인. 읽음은 저장 파일에 넣지 않고 게임을 열 때 초기화한다. 건물·법률·연구 링크는 별도 검증이 필요하다. |
| 2026-12-18 | UI-13 | packages/atlas의 game/{atlas,map_controls,time_controls}.gd, tools/economy.mjs와 web 변경. CSS 측정 코드를 제거하고 Godot 배치를 브라우저에 전달한다. Edge 1366·360px에서 시간 버튼 전부, 휠 차단, 키보드, 새 게임과 저장 복원을 재검증했다. 날짜 테스트에서 2일 10시 복원 확인. |
| 2026-12-18 | UI-14 | 미추적 packages/atlas의 game/{map_legend,map_controls,atlas}.gd 및 web/{index.html,atlas.js,atlas.css} 변경. Edge 기본 지도, 영토, 교역, 왕실 화면을 순서대로 열고 왕관, 나침반, 세 왕국 색상과 이름을 확인했다. |
| 2026-12-18 | QA-03 | `tools/browser_test.mjs`와 실행 안내 추가. build.ps1 전체 성공, Edge 임시 프로필 2회에서 지역 선택·영토·하루·새 시드·저장 복원(시드·날짜·국고)·360px 하루 진행 통과. 건설과 교역 검사는 여전히 별도다. |
| 2026-12-18 | MGMT-13·MGMT-14 | `markets.mjs`, `market_chart.gd`, 지역 창·워커 연결. 워커의 주간 증분 30개를 보관하고 복원 시 교체한다. 같은 지역 재선택 강조 유지. 빌드·Edge 회귀 통과, 10배속 남부 습지 곡물 6주 가격·재고 전환 확인. Godot UI 실패 0(인증서 경고), Node 4개 통과. 기기 터치 확인은 남음. |
| 2026-12-18 | UI-15·UI-16 | `atlas.js`, `atlas.gd`, `region_panel.gd`에서 캔버스 단축키 처리와 지역 헤더 분리. Edge로 상품 목록 Esc 한 번에 지역 4→0 재현 후 수정, 두 번에 걸쳐 4→4→0 확인. 1366·360px 시장 끝까지 스크롤 시 탭 고정, 800×380에서 전체 스크롤 배치 확인. 전체 빌드·Godot UI·Node 4건 통과. 실제 휴대폰 미검증. |
| 2026-12-18 | MGMT-15 | `politics.gd`, `management.gd/.mjs`에 왕국 선택, 투표법, 집단 6개, 승인 요인·법별 입장 조회 추가. 빌드·Edge 320px 지주 펼침, Godot 왕국 전환·승인 상세, Node 원본 불변 등 4건 통과. 심의 법안 문구 보완 후 다음 빌드에서 재검증. 실제 휴대폰 미확인. |
| 2026-12-18 | MGMT-16·MGMT-17 | `management.gd` 후속·선행·진행 중 이동과 상태 필터. Godot 이동·빈 필터 및 정치 문구 테스트, Node 4개, 웹 빌드와 브라우저 회귀 통과. Edge 320px 후속·잠김·가능 탐색 후 제분과 염장 시작 명령 1건 확인. 검색어 입력은 미구현. |
| 2026-12-18 | MGMT-18·MGMT-19 | `industry.gd`, `region_panel.gd`, `atlas.gd`, `management.mjs`에서 필요 기술 연결. 빌드와 Godot UI·Node 4건 통과. Edge 행정청 #1001→인쇄술→360px 복귀, 정밀 기기 공장 건설 비활성 확인. 탐색 명령 발행 0건. 인쇄술 보유 전후는 테스트 세계의 보유 목록을 바꿔 검증했으며 실제 연구 완료까지 기다리지는 않았다. |
| 2026-12-18 | MGMT-20·MGMT-21 | `population.gd/.mjs`, `region_panel.gd`, `atlas.gd`, `economy.mjs`에 선택 지역만 임금·실업과 가계 현금 흐름을 계산하도록 연결. 빌드·Godot UI·Node 5개 통과. Edge 남부 습지 노동자 수지와 320px 임금 확인. 소득 원장 누락은 모의 저장 데이터로 확인. 임금 목표는 기존 화면처럼 주간 표본. |
| 2026-12-18 | MGMT-22·MGMT-23 | `markets.mjs`, `economy.mjs`, `market_chart.gd`, `region_panel.gd` 출처와 거래 추가. 시장 상세는 선택 상품만 전송. 빌드·Godot UI·Node 6건·Edge 회귀 통과. 시드 42 하루 후 남부 습지 곡물 평균 공급 68,150·평균 수요 59,619·당일 거래 59,463이 엔진과 일치. 상인 판매 물량에 재판매 포함. |
| 2026-12-18 | MGMT-24·MGMT-25 | `workplace.mjs`, `management.mjs`, `industry.gd`에 건물별 생산·종사자 추가. 원료는 기존 화면 산식으로 추정, 산출은 실제 기록 사용. Godot UI·Node 7건·빌드 통과. Edge 남부 습지 #1020 산출 1,846.9와 부양가족 포함 1,600명 확인. 종사자 직종별 원장 상세는 남음. |
| 2026-12-18 | MGMT-26 | `markets.mjs`가 기존 `marketScope.ts`를 사용. Godot UI·Node 8건·웹 빌드 통과. Edge 하루 후 자국 곡물 공급 205,431과 세계 공급 533,080이 엔진과 일치. 세계 320px 표기 확인. 이력이 불완전한 주는 제외됨. |
| 2026-12-18 | MGMT-27 | `quotes.gd`, `market_chart.gd`, `region_panel.gd`, `markets.mjs`에 범위별 규모·가격·기준가 대비 정렬과 상품 선택 추가. Godot UI·Node 8건·빌드·브라우저 회귀 통과. Edge 320px 세계 가격 내림차순→고급 가구 ƒ40 추이 이동 확인. 수급비 정렬은 남음. |
| 2026-12-18 | MAP-04 | `tools/borders.mjs`, `map.test.mjs` 두 검사 통과. 시드 42 도시 7곳·왕국·도로 9쌍·양 끝점과 육지 표본이 일치. 접경 11쌍 중 3–4와 5–6은 직통 교역로 없음. 코너 접촉은 제외. 다른 시드 미검증. |
| 2026-12-18 | MAP-05 | `atlas.json`에 기본 마스크 접경 추가, `paint.mjs`로 새 시드에서도 계산. `region_panel.gd` 직통·접경 구분. 빌드·Godot UI·Node 10건 통과. Edge 남부 습지 직통 2곳과 접경 중앙 고원 별도 표시, 새 시드 96177954 접경 대칭 확인. 모든 시드 검사는 하지 않음. |
| 2026-12-18 | MAP-06 | `map_controls.gd`, `atlas.gd`, `web`, `economy.mjs`에 지역 목록 추가. 빌드 성공, Edge 360px 130%에서 목록으로 벨마르 항 이동, 키보드 End로 회색 협곡 이동 확인. 낮은 가로 화면의 새 게임 버튼 간격은 추가 점검 필요. |
| 2026-12-18 | MAP-07·QA-04 | 지도 탐색 기록을 최대 60개 보관하고 새 게임·복원에서 초기화. 빌드 및 Edge 임시 프로필 회귀 통과. 360px 메뉴에서 169%→130% 돌아가기, 키보드와 뒤·앞 이동, 초기 지명 배치·배율·선택·모드 복구, 새 시드·복원 후 기록 초기화 확인. 지도 기록에 열려 있던 관리 창 내용은 포함하지 않는다. |
| 2026-12-18 | MGMT-28·MGMT-29 | `alerts.mjs`, `economy.mjs`, 왕실 소식 설정 추가. 빌드·Godot UI·Node 11건 통과. Edge 360px에서 위험 정지 끈 뒤 시드 42 새 게임 인쇄술을 10배속으로 완료, 1년 8월 16일 자동 정지 및 행정청 기술 잠금 해제 확인. 위험 중복·복원 억제는 단위 테스트로 확인. 위험 설정은 별도 로컬 키 사용. |
| 2026-12-18 | MGMT-30·MGMT-31 | `budget.mjs`, `budget_detail.gd` 등 주간 예산 9개 항목, 원료와 관세의 교차 분류, 지역·건물 이동. 요약은 roundBudget으로 맞추고 세부 합계를 별도 표시. 빌드·Godot UI·Node 12건 통과. Edge 320px에서 정부 임금→행정청 #1001 이동 확인, 정책 명령 0건. 적자·부채 상태 별도 검증은 남음. |
| 2026-12-18 | MGMT-32·MGMT-33·MGMT-34·MGMT-35 | `facility_actions.gd`, `industry.gd`, `management.mjs` 등에서 왕실 증축과 민영화·철거 관리. 엔진이 가동률을 자동 결정하므로 수치만 표시. 빌드·Godot UI·Node 13건 통과. Edge 행정청 철거 첫 클릭 명령 없음→확정→취소→5레벨 증축과 철거 차단 확인. 민영화 켜기·끄기는 시뮬레이션 농장으로 검증. 실제 매각 완료 미확인. |
| 2026-12-18 | MGMT-36·MGMT-37 | `economy.mjs`, `management.mjs/.gd`에 건설점과 완료 포함 합계, 왕실·민간 목록, 증축 건물 바로가기. 빌드·Godot UI·Node 14건 통과. Edge 320px 5레벨 증축 16.7점, 한도 도달 및 행정청 이동 확인. 민간은 빈 목록으로 확인. 배정 0인 경우 원인 추정 없이 대기 표시. |
| 2026-12-18 | QA-05·QA-06 | `build.ps1`이 스크립트 오류·UI 실패·미완료를 확인한다. 잘못된 테스트 호출로 내보내기 중단 확인 후 수정하고 전체 빌드 성공. Godot UI·Node 14건·Vitest 워커/위험/법 9건 통과. `browser_test.mjs` 세금·행정청 증축 2건 적용, 새 시드로 전환 후 복원·재저장 비교 2회 성공. 명령은 Godot 브리지로 전달. 실제 기기 미검증. |
| 2026-12-19 | MGMT-38 | 미추적 packages/atlas의 game/management.gd와 tools/management{,.test}.mjs에 비교 기능이 이미 있었다. management.gd에 증감액 설명과 화면 전환 검사를 추가하고 tools/ui_test.gd에서 세 정책의 5단계 비교, 한도 초과와 갱신, 명령 없이 복귀를 검사했다. Godot UI 실패 0건, Node 14건 통과. Web 내보내기 후 샌드박스에서 esbuild 상위 폴더 접근이 거부되어 승인된 node packages/atlas/tools/bundle.mjs로 재실행하고 정적 파일 복사 완료. 브라우저에서 비교 화면 배치는 미검증. |
| 2026-12-19 | MGMT-39 | 기존 game/budget_detail.gd의 세법별 주간 추정액에 현행 추정액 대비 증감을 추가했다. tools/management.test.mjs에서 장부 조정 전 합계 대조, 관리 테스트 7건 통과. tools/ui_test.gd에서 현행·증감과 지역 이동 통과. |
| 2026-12-19 | MGMT-40·41 | packages/atlas/game/catalog_search.gd 추가, management.gd와 region_panel.gd 연결. 연구 효과·기술명·건물·상품 검색. Godot 헤드리스에서 결과 없음, 해금 효과로 기술 선택, 필요 기술로 잠긴 건물 찾기와 발주 방지 검사 통과. 실제 한국어 IME 입력 미검증. |
| 2026-12-19 | MGMT-42~44 | game/management.gd·atlas.gd, tools/economy.mjs·management.mjs에서 소식 검색과 페이지 이동을 연결했다. 웹 빌드와 Edge 기본 회귀 통과. game/market_chart.gd·region_panel.gd, tools/markets.mjs에서 생산 건물 이동과 최대 260주 추이를 구현했다. Godot UI, 관리 8건, 시장 4건 통과. 생산 목록과 장기 추이는 브라우저 미검증. |
| 2026-12-19 | MGMT-45·46 | tools/management.mjs·economy.mjs와 game/management.gd·atlas.gd에 소식의 회사 상세와 시설 이동을 추가했다. game/industry.gd·region_panel.gd에서 지분·배당·유보 자산과 저택·금융가의 보유 시설을 연결했다. Godot UI 및 관리 9건 통과. 실제 브라우저에서 회사 이동 미검증. |
| 2026-12-19 | MGMT-47·48 | tools/population.mjs·workplace.mjs, game/population.gd·industry.gd에서 지역 직종별 상품 소비와 직장별 충족률을 표시한다. 정수 나눗셈으로 소비량이 0이 되는 문제를 수정했다. tools/management.mjs·economy.mjs, game/region_panel.gd·atlas.gd에서 선택 수량으로 estimateAfterEntry를 호출한다. 웹 빌드·Godot UI와 Node 17건 통과. 직장별 상품 수량은 원장에 없다. |
| 2026-12-19 | QA-07 | packages/atlas/tools/browser_test.mjs --inspect 추가, README.md 갱신. Edge 1366×800에서 남부 습지 곡물 농장 2레벨 예상 일 이익 ƒ92·회수 3,205일, 인쇄술과 종이 공장 검색·선택 및 잠금 확인. 전체 Edge 회귀 통과. 완성된 한글 키 입력으로 검사해 OS 조합 입력은 미검증. |
| 2026-12-19 | MGMT-49·50 | game/management.gd에서 공통 선행 기술을 중복 없이 정리해 남은 연구점과 예상 주수를 표시한다. tools/trends.mjs 추가, management.mjs·economy.mjs, game/atlas.gd·trends.gd에 직종·상품 월별 통계를 연결했다. Godot UI와 관리 테스트 11건 통과. 월별 자료가 빠진 항목은 해당 월을 제외한다. |
| 2026-12-19 | QA-08·UI-17 | tools/browser_test.mjs --inspect 및 --panels, tools/icons.mjs, game/icons.{webp,json}, visuals.gd, time_controls.gd, region_panel.gd, management.gd, population.gd, industry.gd, quotes.gd, tools/management.mjs. 기존 클라이언트 삽화 72개를 묶어 지역·시장·인구·산업·왕실에 사용했다. 웹 빌드, Godot UI 및 Node 18건, Edge 두 경로 통과. 360px에서 지역·인구·산업·예산·첫 달 곡물 가격 90% 확인. 실제 터치 미검증. |
| 2026-12-19 | UI-18 | game/map_controls.gd·region_panel.gd·market_chart.gd·management.gd·politics.gd·trends.gd, tools/management.mjs·ui_test.gd·browser_test.mjs. 지도 모드와 도시 삽화, 현행 법률 접기, 정치 영향력과 공사 진행률, 첫 집계 그래프 간소화. Edge --panels로 시장·정치·공사 화면과 저장 복원 통과. 공사 상세 접기는 다음 화면 검증에 포함한다. |
| 2026-12-19 | UI-19·20 | game/management.gd·market_chart.gd·market_sources.gd·industry_report.gd·industry.gd·region_panel.gd 및 tools/workplace.mjs·ui_test.gd·browser_test.mjs. 수급 구성 원형 그래프, 단계별 순수지 막대, 생산품과 종사자 카드, 상품에서 시장 이동을 구현했다. 빌드·Godot UI·Node 18건 통과. Edge 동시 실행 때 시작 시간 초과 후 --panels 단독 통과. 360px에서 다섯 단계와 공급·수요, 공구 투입과 곡물 산출 및 농부 카드 확인. |
| 2026-12-19 | UI-21·22 | game/operating_flow.gd·facility_actions.gd·industry.gd·region_panel.gd·visuals.gd·politics.gd·household_detail.gd·population.gd 및 tools/population.mjs·management.mjs·ui_test.gd·browser_test.mjs. 매출과 비용 비교, 철거 자재, 가계 수지와 소비 상품 분리, 임금 비교. 빌드·Godot UI·Node 18건 통과. Edge --inspect, --panels를 순차로 실행해 통과했고 360px 가계·상품·임금을 확인했다. |
| 2026-12-19 | UI-23·24 | game/management.gd의 세법 비교와 장부 펼치기, help.gd와 visuals.gd의 도움말을 시간·지도·건설·시장·연구·예산에 연결했다. quotes.gd는 정렬 지표 하나만 표시한다. Node 18건과 Godot UI 검사, 웹 빌드, Edge --hints 통과. 1366px 첫 툴팁 높이와 360px 도움말 표시를 확인하고 건설 선택과 닫기 후 저장본 발주가 0건임을 검사했다. 실제 터치 기기 미검증. |
| 2026-12-19 | Pages·QA-09 | 0d3d44f로 Godot만 배포하도록 전환했다. 첫 빌드의 템플릿 경로 오류를 b627f55로 고쳐 Actions 50459722633이 성공했다. 커밋에서 추출한 워커 테스트 3건 통과. Edge 터치 에뮬레이션에서 건설 설명을 열고 닫을 때 2건이 발주되어 game/help.gd에서 원본 터치도 소비하도록 수정했다. tools/browser_test.mjs의 --hints에 터치 검사를 추가했다. 로컬 재빌드·UI 검사와 터치 재검사 통과, 저장된 발주 0건 확인. |
| 2026-12-19 | QA-10 | de78df4 [배포 성공](https://github.com/phy-ce/econ-sim/actions/runs/50459973645). 공개 주소에서 `node packages/atlas/tools/browser_test.mjs --pages --hints` 통과. 지역 탐색, 세금, 증축, 하루 진행, 새 게임, 저장·복원 및 360px 터치 도움말을 검사했다. 도움말에서 건설을 눌러도 발주 0건, 로컬 별도 검사에서 닫은 뒤 정상 터치 1회로 1건 확인. 실제 모바일 기기 미검증. 기존 웹 게임과 Godot 저장 공간은 분리되어 있다. |
| 2026-12-19 | UI-25 | 미커밋 packages/atlas/game/{politics,management}.gd와 tools/{management.mjs,management.test.mjs,ui_test.gd,browser_test.mjs}. 영향력과 승인도를 한 줄로 표시하고 법별 점수와 심의 중 반영분을 도움말로 분리했다. 법안별 조건과 기존 igChangeShock의 집단별 제안 반응을 표시한다. 장기 효과 예측은 미구현. Node 19건, Godot UI 검사, 웹 빌드, Edge --panels 통과. 360px에서 6개 집단, 선택 행 대비와 승인도 도움말을 확인하고 데스크톱에서 인두세 조건 및 반응을 확인했다. 실기기와 공개 배포는 이번 범위에서 미검증. |
| 2026-12-19 | UI-26·MGMT-51·52 | 미커밋 game/{management,market_chart,region_panel}.gd, tools/{management,markets,markets.test,browser_test}.mjs, tools/ui_test.gd. 건설점 기록 없음과 대기를 구분하고 취소 손실과 예치금 반환액을 확인 화면에 유지했다. 분류·정렬 시 배정 순서 변경을 숨긴다. 시장에서 생산 건물 및 소비 건물의 예상 투입량을 조회한다. Node 20건·Godot UI·웹 빌드·Edge --panels 통과. 360px에서 공구 소비 3곳과 벌목장 이동, 두 행정청 증축 및 상한 3.5점씩 배정, 상세 펼치기를 확인했다. |
| 2026-12-19 | MGMT-53·54·55 | 미커밋 game/{atlas,management,trends,tech_graph}.gd, tools/{economy,management,management.test,trends,browser_test}.mjs, tools/ui_test.gd. 검색 전에 유형을 함께 적용하고 새 월간 통계에 기록 누락과 0 구분을 추가했다. 연결도에서 선택과 연구 명령을 분리했다. 웹 빌드·Godot UI·Node 20건·Edge --inspect 및 --panels 통과. 360px 세 왕국의 농부 임금 및 농장 레벨, 소식 필터, 기술 연결도에서 기계식 식품 가공 선택과 상세 복귀 확인. 좁은 버튼의 식품 표기를 줄이고 목표까지 총 연구점으로 맞췄다. |
| 2026-12-19 | SAVE-01 | 미커밋 game/{atlas,map_controls}.gd, web/atlas.js, tools/{economy,browser_test}.mjs, tools/ui_test.gd, README.md. 수동·월별 슬롯과 읽기 전용 이전 웹 저장 목록을 추가하고 시드 0을 구분했다. Node 20건, Godot UI, 웹 빌드, Edge --saves 통과. 임시 프로필에서 수동 복원, 메뉴로 자동 저장 켜기, 30일째 자동 저장, 이전 키에 둔 테스트 저장 복원과 원본 보존, 손상된 저장 거부 확인. 실제 사용자의 이전 저장은 읽지 않았다. |
| 2026-12-19 | NAV-01 | game/{atlas,region_panel,population}.gd, tools/ui_test.gd, tools/browser_test.mjs. 지역별 탭과 산업·가계·시장 선택을 기록하고 지역 가격 목록의 공급·수요를 툴팁으로 옮겼다. Godot UI, 웹 빌드, Node 20건, Edge --panels 통과. 모바일 너비에서 공구 소비 목록 → 벌목장 → 이전 화면 → 앞으로 이동을 검증했다. |
| 2026-12-19 | 배포 722b53e | [Actions 50465742532](https://github.com/phy-ce/econ-sim/actions/runs/50465742532) 성공. 공개 주소에서 Edge --desktop --pages --saves 통과. 새 지도, 수동·월별·이전 저장 복원, 세금과 증축, 탐색을 확인했다. |
| 2026-12-19 | PC-01 | game/{atlas,management,region_panel,map_controls,time_controls,window_grip}.gd, web/{hud.css,index.html,atlas.js}, tools/{ui_test.gd,browser_test.mjs}, README.md. 3배속, Space·숫자키·왕실 단축키와 창 이동·초기화. 검색 Esc가 창까지 닫아 탐색 검사가 실패한 뒤 입력 종료를 별도 처리했다. Node 20건, Godot UI, 웹 빌드, Edge --desktop --workspace 재검사 통과. |
| 2026-12-19 | PC-02 | 6ec1c61 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50466757335) 및 공개 Edge --desktop --workspace 통과. game/{atlas,map_controls,window_grip}.gd, tools/{economy,browser_test}.mjs, tools/ui_test.gd, web/index.html. PC 지도 오른쪽에 7개 바로가기와 미확인 소식 배지 추가. Godot UI, Node 20건, 웹 빌드 및 Edge --desktop --dock에서 미확인 1건 → 0건, 연구 화면 열기·닫기 및 저장 복원 통과. |
| 2026-12-19 | PC-03 | 4a5283e [배포](https://github.com/phy-ce/econ-sim/actions/runs/50468023625) 및 공개 Edge --desktop --dock 통과. game/trends.gd, tools/{trends,management.test,browser_test}.mjs, tools/ui_test.gd에 건설·주간 재정·자산과 소유·생활비와 생산성, 부호가 있는 비교 막대와 직전 기록 대비 도움말 추가. Node 20건, Godot UI, 웹 빌드와 Edge --desktop --charts 통과. 1366×800에서 두 달 경과 후 세 왕국을 동시에 볼 수 있도록 그래프 높이를 조정했다. |
| 2026-12-19 | PC-04 | 5dde9e4 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50494214356) 및 공개 Edge --desktop --pages --charts 통과. game/{atlas,help,trade_hint}.gd, tools/{browser_test.mjs,ui_test.gd}에서 교역선 강조와 양방향 상위 3개 화물 도움말을 추가했다. Godot UI, Node 20건, 웹 빌드, Edge --desktop --trade 통과. 남부 습지행 공구 128 표시를 확인했다. 지역별 상대 교역처는 다음 절에서 보완한다. |
| 2026-12-19 | PC-05 | 7b84f4f [배포](https://github.com/phy-ce/econ-sim/actions/runs/50496242830) 성공. 공개 Edge --desktop --pages --trade 첫 실행 시간 초과 후 단독 재실행 통과. game/region_panel.gd, tools/{browser_test.mjs,ui_test.gd}, README.md에 상품별 운송 상대 지역과 수량 도움말을 추가했다. Godot UI에서 발송·도착·화물 소진, Node 20건, 웹 빌드와 로컬 Edge --desktop --trade 통과. 거래 탭은 아직 텍스트 중심이다. |
| 2026-12-19 | PC-06 | 5ecad2b [배포](https://github.com/phy-ce/econ-sim/actions/runs/50497000226)와 공개 Edge --desktop --pages --trade 통과. game/{market_chart,region_panel,time_controls}.gd와 tools/{browser_test.mjs,ui_test.gd}에서 공통 숫자 표기를 k/M/B/T로 축약하고 인구·수급·공사비·왕실 현금 전체 값과 거래량 비교 막대를 추가했다. Godot UI, Node 20건, 웹 빌드 통과. 로컬 서버 종료로 시간 초과 후 서버 재시작, Edge --desktop --trade 재검사 통과. 국고 ƒ11.1M과 도움말 ƒ11,104,629를 확인했다. |
| 2026-12-19 | PC-07 | 38ece18 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50497851556)와 공개 Edge --desktop --pages --trade 통과. game/management.gd, tools/{ui_test.gd,browser_test.mjs}, README.md에 예산 9개 항목의 정의와 전체 금액, 신용 한도 설명을 추가하고 Button 정렬 오류를 수정했다. Godot UI, Node 20건, 웹 빌드 및 Edge --desktop --accounts 통과. 주조 이름과 관세 금액에 올린 도움말을 확인했다. 세법별 설명은 다음 절에 보완한다. |
| 2026-12-19 | PC-08 | 222fc4e [배포](https://github.com/phy-ce/econ-sim/actions/runs/50498185669) 및 공개 Edge --desktop --pages --accounts 통과. game/{management,budget_detail}.gd, tools/{ui_test.gd,browser_test.mjs}에 징수율과 세법 3종, 주간 세입 차액, 납세 인구 도움말 추가. Godot UI, Node 20건, 웹 빌드 통과. Edge 첫 검사 시간 초과 후 단독 --desktop --accounts 재실행 통과. 인두세 ƒ56,874와 현행 대비 ƒ-83,548을 확인했다. |
| 2026-12-19 | PC-09 | 708eac8 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50500060133) 및 공개 Edge --desktop --pages --accounts 통과. game/{region_panel,population,population_ring}.gd, tools/{ui_test.gd,browser_test.mjs}, README.md에서 PC 지역 창 높이 고정, 인구 원그래프와 색상 범례, 선택한 가계 자동 스크롤 추가. Godot UI, Node 20건, 웹 빌드 및 Edge --desktop --people 통과. 소작농 94.5%와 661,540명, 클릭 후 가계 수지 확인. 로컬 마우스 해제부터 선택 반영 10ms는 실제 화면 출력 시간과 다르다. |
| 2026-12-19 | PC-10 | 0c3a68f [배포](https://github.com/phy-ce/econ-sim/actions/runs/50500389983) 및 공개 Edge --desktop --pages --people 통과. 공개 마우스 해제에서 선택까지 13.2ms. game/{share_ring,population,management}.gd, tools/{ui_test.gd,browser_test.mjs}, README.md에서 인구 원그래프를 공용으로 분리하고 주간 수입·지출 원그래프와 색 범례, 항목별 도움말과 상세 이동 추가. Godot UI, Node 20건, 웹 빌드, Edge --desktop --people --accounts 통과. 국영 손익의 부호 변경과 주조 ƒ48,600 비중 25.7%를 확인했다. |
| 2026-12-20 | PC-11 | b4b835d [배포](https://github.com/phy-ce/econ-sim/actions/runs/50511169856) 및 공개 Edge --desktop --pages --people --accounts 통과. game/politics.gd, tools/{ui_test.gd,browser_test.mjs}에서 구성원·영향력 원그래프에 같은 색상을 적용하고 조각 선택으로 승인도 내역을 연다. Godot UI, Node 20건, 웹 빌드와 로컬 Edge --desktop --politics 통과. 농민 구성원 1,869,061명과 영향력 67.4%를 확인했다. 승인도 설명이 길어지면 목록 하단은 스크롤한다. |
| 2026-12-20 | PC-12 | 31abda4 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50511490663) 및 공개 Edge --desktop --pages --politics 통과. game/household_detail.gd, tools/ui_test.gd에서 세전 소득 비중과 납세액을 분리하고 단일 소득원을 한 줄로 표시한다. Godot UI에서 임금 90·지대 30·세금 20의 세전 합계 120, 단일 출처와 이전 저장본 확인. Node 20건, 웹 빌드 및 Edge --desktop --people 통과. 브라우저에서는 소작농 판매와 납세를 확인했으며 복수 출처는 Godot UI 예제로 검증했다. |
| 2026-12-20 | PC-13 | 31a9294 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50511755965) 및 공개 Edge --desktop --pages --people 통과. game/industry.gd, tools/{ui_test.gd,browser_test.mjs}에 소유 지분 원그래프와 배당·유보 자산 설명 추가. 지분 합계가 불완전하거나 소유주가 한 곳이면 그래프를 숨긴다. Godot UI에서 국가·저택 각 50%와 소유주 이동, 빈 지역 전환 확인. Node 20건, 웹 빌드, Edge --desktop --industry 통과. 실제 시작 농장은 단일 소유주라 공동 소유는 UI 예제로 검증했다. |
| 2026-12-20 | PC-14 | 9e60445 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50512040699) 및 공개 Edge --desktop --pages --industry 통과. game/{industry,operating_flow}.gd, tools/{ui_test.gd,browser_test.mjs}에서 고용 과부족과 가동률·일 이익·주간 이동평균·비용 도움말 추가. Godot UI에서 일자리 0, 정원 초과·미달과 차액 확인. Node 20건, 웹 빌드, Edge --desktop --industry 통과. 남부 습지 농장 450명 고용과 일자리 400개, 주간 추정 ƒ-1,804 확인. |
| 2026-12-20 | PC-15 | 762a0b2 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50512254009) 및 공개 Edge --desktop --pages --industry 통과. game/{atlas,region_panel}.gd, tools/browser_test.mjs에서 마우스 경계 이동 시 셰이더와 도시 버튼만 갱신하고 확대 중심 계산을 통합했다. PC에서 내용 높이 변경마다 창을 재배치하지 않는다. Godot UI, Node 20건, 웹 빌드와 로컬 Edge --desktop --layout --people --workspace 통과. 경계 이동 시 전체 배치 호출 0회, 확대 시 1회, 선택 반영 11.8ms 확인. 실제 모니터 출력 지연은 별도다. |
| 2026-12-20 | PC-16 | 5ef1448 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50512507712) 및 공개 Edge --desktop --pages --layout --people --workspace 통과. 선택 반영 8.4ms, 실제 화면 렌더 시간은 미측정. game/region_panel.gd, tools/{management,management.test,browser_test}.mjs, tools/ui_test.gd, README.md에 발주 한도·제약 요인과 다른 자국 지역의 수량 도움말 추가. Godot UI, Node 20건, 웹 빌드와 Edge --desktop --capacity 통과. 남부 습지와 동부 삼림의 농장 각각 40레벨과 동시 공사 한도를 확인했다. |
| 2026-12-20 | PC-17 | 6357980 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50512832286) 및 공개 Edge --desktop --pages --capacity 통과. game/facility_actions.gd, tools/{browser_test.mjs,ui_test.gd}에 증축 후 레벨·총 공사비·별도 예치금과 제한 사유, 민영화와 철거 설명을 추가했다. Godot UI, Node 20건, 웹 빌드와 Edge --desktop --facility 통과. 동부 삼림 행정청 14레벨에서 5레벨 증축을 가리켜 19레벨과 예상 ƒ2,203,846을 확인했다. |
| 2026-12-20 | PC-18 | f6c46c7 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50513057213) 및 공개 Edge --desktop --pages --facility 통과. game/market_sources.gd, tools/{markets,markets.test,browser_test}.mjs, tools/ui_test.gd에서 수급 출처의 이동평균·당일·혼합 집계 설명과 기타 구성 내역을 제공한다. Godot UI, Node 20건, 웹 빌드와 로컬 Edge --desktop --sources 통과. 남부 습지 곡물 수요의 이동평균 59,636과 소작농 소비 64.4%를 확인했다. 기타 상세는 최대 8개까지 표시한다. |
| 2026-12-20 | PC-19 | 5ad1554 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50513266270) 및 공개 Edge --desktop --pages --sources 통과. game/quotes.gd, tools/{markets,browser_test}.mjs, tools/ui_test.gd에서 기준가 중심의 양방향 가격 막대와 상품별 현재가·기준가·등락률·전체 시장 규모 도움말을 추가했다. Godot UI, Node 20건, 웹 빌드 및 Edge --desktop --quotes 통과. 공구의 기준가 ƒ10.00, 현재가 ƒ16.29, +62.9%를 확인했다. |
| 2026-12-20 | PC-20 | 3671b41 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50513460008) 및 공개 Edge --desktop --pages --quotes 통과. game/region_panel.gd, tools/{browser_test.mjs,ui_test.gd}, README.md에서 시세 선택을 탐색 기록에 넣고 정렬 기준과 방향을 복원한다. 저장 전후 원본 국고 잔액도 비교한다. Godot UI, Node 20건, 웹 빌드와 로컬 Edge PC 통합 검사 통과. 공구 선택 후 뒤로 가기에서 곡물·기준가 대비 내림차순을 확인했다. 긴 목록 중간의 복원은 별도 검증이 필요하다. |
| 2026-12-20 | PC-21 | d94bd8d [배포](https://github.com/phy-ce/econ-sim/actions/runs/50513745133) 및 공개 Edge PC 통합 검사 통과. game/region_panel.gd, tools/{ui_test.gd,browser_test.mjs}에서 시세표 데이터가 늦게 도착하면 응답 후 스크롤을 복원한다. Godot UI에서 24개 항목을 늦게 전달하고 240px 복원 확인. Node 20건, 웹 빌드, 로컬 Edge --desktop --quote-scroll 통과. 처음 브라우저 검사는 행 사이를 눌러 선택을 놓쳤으므로 행 중앙을 누르고 선택 지역과 앞으로 가기를 검증하도록 수정했다. 정밀 기기 선택 전후에 같은 목록 위치를 확인했다. |
| 2026-12-20 | PC-22 | 37227fe [배포](https://github.com/phy-ce/econ-sim/actions/runs/50514031595) 및 공개 Edge --desktop --pages --quote-scroll 통과. game/{region_panel,population,industry}.gd와 tools/ui_test.gd에서 가계·산업 응답이 늦을 때도 목록을 채운 뒤 위치를 복원한다. 이전 지역 응답 무시와 가계 185px·보유 시설 200px 복원 확인. Godot UI, Node 20건, 웹 빌드 및 Edge --desktop --quote-scroll --people --industry --facility 통과. 기존 웹판의 세부 자산·상품 조회, 창 배치·언어, 장기 플레이 검증은 남아 있다. |
| 2026-12-20 | PC-23 | 2a4105b [배포](https://github.com/phy-ce/econ-sim/actions/runs/50543965229) 및 공개 Edge --desktop --pages --quote-scroll --people --industry --facility 통과. game/{trends,management,owner_list}.gd, tools/{trends,management.test,browser_test}.mjs, tools/ui_test.gd에서 왕국별 저택·금융가의 현재 보유 시설과 지대·레벨을 구분하고 산업 창으로 연결한다. Godot UI, Node 21건, 웹 빌드와 로컬 Edge --desktop --owners에서 동부 삼림 저택 3곳·29레벨·지대 1곳 및 산업 창 연결 확인. |
| 2026-12-20 | PC-24 | 7d114a1 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50585085345)와 공개 Edge --desktop --pages --owners 통과. game/{atlas,industry,population,region_panel,owner_groups}.gd와 tools/{management,management.test,browser_test}.mjs, tools/ui_test.gd, README.md에서 저택·금융가의 지분을 계층별로 합산하고 가계로 연결했다. Godot UI, Node 22건, 웹 빌드와 Edge --desktop --owners --holders에서 동부 삼림 저택 하급 귀족 64.02% 선택, 해당 가계 열기, 뒤로 지분 화면 복원 확인. 가계에서 소수 계층이 0.0%로 표시되는 부분은 다음 절에서 수정한다. |
| 2026-12-20 | PC-25 | dde5416 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50586665858)와 공개 Edge --desktop --pages --owners --holders 통과. game/{atlas,region_panel,population,household_detail,time_controls,share_ring}.gd, tools/{population,management.test,browser_test}.mjs와 tools/ui_test.gd에서 지역 직종별 보유 지분과 금융가 이동, 뒤로 복원을 추가했다. 전체 지역 좌수를 분모로 계산하며 소수 비중을 <0.1%로 구분한다. Godot UI, Node 23건, 웹 빌드 및 Edge --desktop --owners --holders --portfolio 통과. 동부 삼림 하급 귀족에서 금융가 지분 87.68%와 복원 확인. |
| 2026-12-20 | PC-26 | f83c771 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50588426904) 및 공개 Edge --desktop --pages --owners --holders --portfolio 통과. 시장 생산·소비 건물에 지역·건물·소유주 검색, 수량·레벨·가동률·손익·이름·소유주 정렬과 뒤로 가기 복원 추가. Node 23건, Godot UI, 웹 빌드, 로컬 Edge --desktop --facilities 통과. 세계 곡물 생산 6곳 중 동부 1곳 필터와 상세 복귀 확인. 공개 검증 대기. |
| 2026-12-20 | PC-27 | af3d3d4 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50596751531) 및 공개 Edge --desktop --pages --facilities 통과. 시장 수요와 상품 시세에 주민 구매 제한 표시와 지역별 필요 기술 툴팁 추가. Node 24건, Godot UI, 웹 빌드, 로컬 Edge --desktop --quote-history --facilities 통과. 공개 검증 대기. |
| 2026-12-20 | PC-28 | 2f0ad20 [배포](https://github.com/phy-ce/econ-sim/actions/runs/50597341806) 및 공개 Edge --desktop --pages --quote-history --facilities 통과. tools/campaign.test.mjs에서 시드 42 구빈법 개정과 인쇄술 연구 중 90일째 JSON 저장 후 migrateWorld로 복원. 181일째 구빈법, 365일째 종이 수요 해금·주간 시세 52개·월간 지표 12개 및 연속 진행과 일치 확인. Node 25건 통과. 브라우저 1년 연속 실행은 별도다. |
| 2026-12-20 | PC-29 | game/{window_grip,management,region_panel}.gd와 tools/{economy,browser_test}.mjs, tools/ui_test.gd에서 지역·관리 창의 이동 범위 내 상대 위치를 브라우저에 따로 저장한다. 잘못된 좌표는 무시하고 Home 또는 더블클릭으로 초기화한다. Godot UI 실패 0, 웹 빌드, 로컬 Edge --desktop --position-reload --workspace 통과. 새로고침 후 이동한 손잡이에서 Home으로 저장값 제거 확인. PC-28과 함께 로컬에 보관했다. |
| 2026-12-20 | PC-30 | game/language.gd와 uid, project.godot, atlas.gd, map_controls.gd, map_legend.gd, time_controls.gd, web/{atlas.js,index.html}, tools/{economy,browser_test}.mjs, ui_test.gd에 지도·저장·달력 언어 전환 추가. 1000px 초과 PC에서 EN 또는 한 버튼으로 전환한다. 기존 estera-lang은 최초 기본값으로만 읽고 estera-atlas.language에 별도 저장. Godot UI, 웹 빌드, Edge --desktop --language --position-reload --workspace 통과. 상세 도움말과 동적 문장은 일부 한국어다. |
| 2026-12-20 | PC-31 | game/{language,region_panel,atlas}.gd, tools/browser_test.mjs에서 지역 개요·시장 요약·건설의 기본 문구를 번역하고 화면에 남은 너비로 지명 크기 조정. Godot UI와 웹 빌드 통과. Edge에서 Southern Marshes와 뒤로 가기 버튼이 있는 Northern Mining District 전체 표시 확인. |
| 2026-12-20 | PC-32 | game/{language,atlas,market_chart,market_sources,quotes}.gd와 tools/{browser_test.mjs,ui_test.gd}에서 시장 수급 원그래프와 수요 제한, 시세, 시설 정렬·툴팁을 번역했다. 한국어와 영어로 시설과 소유주를 찾고 언어 전환 후에도 검색 유지. Godot UI 실패 0, 웹 빌드와 로컬 Edge --desktop --language --position-reload --workspace --facilities 및 --language --facilities --quote-history 통과. 영문 Tools에서 동부 검색이 Eastern Forest 한 곳으로 남음. 거래 도움말 등 일부 문구는 한국어다. |
| 2026-12-20 | PC-33 | game/{language,atlas,population,household_detail,share_ring}.gd와 tools/{ui_test.gd,browser_test.mjs}에서 계층·임금·가계와 소득 원그래프에 영어 표시 추가. 선택한 수입원과 가계 탭을 유지한다. Godot UI 실패 0, 웹 빌드와 로컬 Edge --desktop --language --people --facilities --portfolio 통과. 세전 합계 120 및 세금 20, 지대 설명과 소작농 94.5% 일일 수지 화면 확인. |
| 2026-12-20 | PC-34 | game/{language,management,budget_detail,atlas}.gd와 tools/{ui_test.gd,browser_test.mjs}에서 예산 원그래프, 정책 비교, 세목 및 주조·관세 툴팁에 영어 표시 추가. 언어 전환 전후 합계와 발행 명령 목록 불변. Godot UI, 웹 빌드, 로컬 Edge --desktop --language --accounts --people --facilities --position-reload --workspace --saves 통과. 주조 ƒ48,600과 관세 ƒ0 도움말 및 월별·이전 웹·수동 저장 격리 확인. |
| 2026-12-20 | PC-35 | game/{language,management,budget_detail,atlas}.gd, tools/{ui_test.gd,economy.mjs}에서 법률 효과와 개정 요건, 집단별 승인도, 예산의 세법별 안내 번역. Godot UI와 웹 빌드 통과. 언어 변경 전후 세법 개정 목록을 펼친 채 35% 조건, 180일, 승인도 +5 확인. |
| 2026-12-20 | PC-36 | game/{language,management,politics,atlas}.gd 및 tools/{economy,browser_test}.mjs에서 정치 원그래프, 왕국 선택, 투표법·이해집단 설명 번역. 다른 관리 화면 데이터를 기다릴 때 언어 전환으로 이전 데이터를 읽지 않게 보호. Godot UI 실패 0, 웹 빌드와 로컬 Edge --desktop --language --politics --accounts 통과. 영문 농민 선택 상태, 영향력 67.4%, 법률 세 항목 확인. |
| 2026-12-20 | PC-37 | game/{language,management,tech_graph,atlas}.gd, tools/{economy,management,management.test,browser_test}.mjs, ui_test.gd에서 17개 기술과 선행 경로, 해금 효과, 영문 검색, 선택 유지 구현. Godot UI, 웹 빌드와 로컬 Edge --desktop --language --tech-language --politics 통과. |
| 2026-12-20 | PC-38 | game/{language,management}.gd와 tools/browser_test.mjs에 공사 화면 번역 및 --project-order 추가. 로컬 Edge에서 같은 건물의 두 증축을 순서 변경하고 맨 앞을 중지·재개한 뒤 새 게임과 복원을 거쳐 고유 번호 순서와 진행량이 유지됨을 확인했다. |
| 2026-12-20 | PC-39 | game/{language,management}.gd와 tools/{management,management.test,browser_test}.mjs에서 영문 소식과 회사 보기, 양쪽 언어로 검색 추가. 영문이 누락된 예전 사건은 한국어 원문을 사용한다. Node 26건, Godot UI, 웹 빌드, 로컬 Edge --desktop --language --dock --tech-language --project-order 통과. |
| 2026-12-20 | PC-40 | game/{language,management,trends}.gd, tools/{ui_test.gd,browser_test.mjs}에서 월간 차트 번역. 5년과 공급 지표 선택 유지, Edge --desktop --monthly-chart --project-order에서 저장 복원 후 두 달간 곡물 시세 확인. |
| 2026-12-20 | PC-41 | game/{language,atlas,owner_groups,owner_list,industry}.gd와 tools/browser_test.mjs에서 보유 시설과 가계 지분의 언어 전환. Edge --desktop --language --owners --holders --portfolio --industry 통과. 동부 삼림 저택 지분에서 가계와 금융가로 왕복 확인. |
| 2026-12-20 | PC-42 | game/{language,industry,industry_report}.gd, tools/economy.mjs에서 건물 운영·원료·종사자·생산 방식 번역. 건물 선택줄은 이름과 레벨을 남기고 번호와 소유주를 툴팁으로 옮겼다. 영문 행정청 14레벨 전체 표시 확인. |
| 2026-12-20 | PC-43 | game/{language,facility_actions,region_panel}.gd와 tools/{ui_test.gd,browser_test.mjs}에서 발주 한도, 증축·매각·철거와 회수 안내 번역. 언어 변경 시 마지막 레벨 철거가 실행되지 않음을 확인. Godot UI 실패 0, 웹 빌드, 로컬 Edge --desktop --language --facility --industry --project-order --monthly-chart 통과. |
| 2026-12-20 | PC-44 | tools/campaign.test.mjs의 시드 42에서 연구, 금융가 자산 성장, 저장 복원 후 투자법과 인두세 개정 검증. Node 27건과 Edge 연구 시작·중단, 공사 순서, 월별 그래프 및 언어 전환 통과. |
| 2026-12-20 | MAP-08 | game/sea.gd와 sea/에 Twemoji 범선·닻·고래, 해안 위치 검사와 물결 연출 추가. web/index.html과 README에 CC BY 4.0 출처 명시. Edge --sea에서 항구와 범선 확인. |
| 2026-12-20 | MAP-09 | sim/src/{world,data,i18n,economy}.ts, atlas의 지도 생성·마스크·셰이더·저장 복원에 백송 산맥, 황금 들녘, 붉은 절벽 추가. 기본 createWorld는 7개 유지. 기존 7곳에서 새 10곳으로 전환 후 복원 확인. |
| 2026-12-20 | MAP-10 | tools/paint.mjs에 풍차와 제련소를 그리고 시드 52 기본 지도를 생성했다. Node 28건, Godot UI 실패 0, 웹 빌드 및 Edge --desktop --frontier --sea --legacy-map --project-order 통과. 동일 시드에서 10→7→10 전환 후 날짜·국고·공사 순서 복원 확인. |
| 2026-12-20 | MAP-11 | tools/paint.mjs와 game/map_controls.gd에서 시설별 생산량 보너스를 지명 툴팁으로 표시. tools/map.test.mjs에서 실제 regionPerk와 대조했다. Edge --desktop --bonuses --language --legacy-map --tech-language --monthly-chart 통과. 황금 들녘의 곡물 농장과 식료품 공장 각 +10%를 양 언어에서 확인. |
| 2026-12-20 | MAP-12 | tools/campaign.test.mjs에서 시드 42·52 모두 90일 복원과 연속 진행의 365일째 전 지역 시장, 주민 생존과 교역망 점검. sim/src/encyclopedia.ts에서 확장 지역 탐광 정보 조회 오류와 지역 수 설명 수정. tools/map.test.mjs에서 두 지도의 광맥 상한 확인. Node 30건, sim 타입 검사, Godot UI 실패 0. Edge --desktop --legacy-map --saves로 저장 슬롯 분리 확인. |
| 2026-12-20 | PC-45 | game/language.gd, help.gd, map_controls.gd, tools/economy.mjs, web/atlas.js에서 시간·국고·왕실 툴팁, 지도 생성, 저장 및 자동 정지 메시지, 접근성 이름을 영어로 표시. 번역이 없는 과거 사건은 원문 유지. |
| 2026-12-20 | MAP-13 | game/route_panel.gd, trade_hint.gd, atlas.gd에 양방향 전체 화물 내역과 선택 강조, 운송량·확대 비율에 따른 길 굵기 추가. 게임 날짜·시간으로 화살표 위치를 결정한다. 클릭, Esc 닫기, 언어 전환, 정지·진행·재정지를 Edge --desktop --routes로 검증했다. |
| 2026-12-20 | MAP-14~15 | game/inland.gd와 inland/에 Twemoji 동물·통나무와 갱구를 추가하고 해안·길·도시와 거리를 검사한다. 지형 화면에만 표시. README, web/index.html에 출처와 라이선스 기재. Node 30건, Godot UI 실패 0, 웹 빌드, Edge --desktop --language --routes --saves --sea와 --legacy-map 통과. |
| 2026-12-21 | QA-09 | 4fe7448의 Linux 검사에서 실행 환경의 기본 언어 차이로 날짜·교역로 6건 실패. 3d6392c에서 tools/ui_test.gd에 한국어 초기화와 영어 확인 추가. 로컬 --language en 및 ko 실패 0. [Pages 배포](https://github.com/phy-ce/econ-sim/actions/runs/50641096080)와 [공개 게임](https://phy-ce.github.io/econ-sim/) Edge --desktop --pages --language --routes --legacy-map --sea 통과. 한영 전환·새로고침, 기존 7개와 새 10개 지역 간 왕복, 교역로 클릭과 정지·재개·재정지, 세금·증축·저장 복원 확인. 여러 시드의 장기 균형과 번역이 없는 구형 사건은 남아 있다. |

### 3D-01 · 2026-12-22

- 완료 — packages/terrain3d의 project.godot, main.tscn, terrain.gd, sea.gdshader와 실행 파일 play.cmd 추가. ArrayMesh 지형·수면, MultiMesh 숲, 실시간 그림자와 카메라. 게임 중 시드 변경 없음.
- 검증 — Godot 4.7.2 Windows Compatibility, RTX 3060 Ti. `-- --check`로 시드 42의 전체·근접 및 43의 상공 화면(view0~2.png)을 저장했다. `-- --bench`는 시드 42 고정, 1920×1080, VSync 해제, 회전 중 35프레임 예열 후 120프레임씩 GPU 화면 읽기 포함. 기본 448격자 전체·확대 p95 7.868/7.578ms, 280격자 7.664/7.266ms, 224격자 8.077/6.950ms. 초기 생성 제외.
- 남음 — 지형만 측정했다. 강은 수계 시뮬레이션 없이 곡선으로 조각했다. 웹 성능, 경제·지역 데이터 연결은 미검증. 다음은 웹 회전 측정.

### 3D-02 · 2026-12-22

- 완료 — packages/terrain3d/terrain.gd, sea.gdshader, project.godot. 최대 축소·최저 각도에서 수면 하단이 잘리고 외곽 평면과 물결 크기가 달라지는 현상을 재현했다. 카메라 거리를 늘리고 단일 수면 메시를 확장했다. 원거리 잔물결을 줄이고 고지대 높이와 설산 조명, 그림자, 4× MSAA를 조정했다.
- 검증 — Godot 4.7.2 Windows에서 --check로 view0~5.png 저장. 최대 축소·최저 각도에서 16방향으로 돌며 1280×800 화면 네 변을 4픽셀 간격으로 검사해 배경색 노출 0건. RTX 3060 Ti, 1080p, 시드 42, 448격자, 화면 읽기 포함 --bench 회전 p95 전체 8.359ms, 확대 7.441ms. 보고된 그래픽 메모리 약 103MiB.
- 남음 — 웹과 경제 시뮬레이션 통합 전이다. 다음은 웹에서 같은 회전 구간 검증.

### 3D-03 · 2026-12-22

- 독립 시안 packages/terrain3d/regions.gd, labels.gd, terrain.gd, sea.gdshader에서 평면 구역을 먼저 나누고 물길·인접·해안·산지·숲·고도를 반영했다. 수면 격자 간격을 점진적으로 늘리고 공통 물결을 사용한다. 시드 42와 43에서 특성·지명 검사 통과. 42에서 24,480시점 수면 경계 표본 48,960개 검사.
- 실제 게임 packages/atlas/game/terrain_view.gd, terrain_water.gdshader, atlas.gd, map_controls.gd, map_legend.gd, region_panel.gd에서 동일한 ID 마스크와 강 좌표로 지형을 만들고 기존 지역 창·건설·왕실·교역에 연결했다. 원래 지도 이미지 파일은 보존했다. 기본 atlas.json에 강과 지역 특성·한영 이름을 추가했다.
- packages/atlas/tools/regions.mjs, paint.mjs, economy.mjs, web/atlas.js에서 새 지도마다 지역 고유명과 단일 지형 명칭을 결정하고 새 게임에서만 독립 난수로 농지·산림·부지·광맥을 추가했다. 기존 저장 자원은 유지한다. 과거 사건의 문장에 기록된 구 지명은 재작성하지 않았다.
- Godot 4.7.2 UI 실패 0, Web 내보내기 통과. tools/terrain_sweep.gd는 숨긴 창의 별도 SubViewport에서 시드 52, 480×300, 기본 배율, 수평 1도 간격 360방향 × 기울기 68단계. 24,480프레임의 화면 표본에서 배경색 노출 0, 수면 격자 전환부 녹색 채널 차이 0.15 초과 0. 전 픽셀·모든 시드·모든 배율 검사는 아니다.
- `node --import tsx --test packages/atlas/tools/regions.test.mjs packages/atlas/tools/map.test.mjs` 6건 통과. 저장 마이그레이션과 30일 진행 포함. `node packages/atlas/tools/browser_test.mjs --desktop --sea --terrain --language --legacy-map --routes` headless Edge 통과. 화면 회전·초기화, 경제 지역 이름, 한영 전환, 새 게임·저장·복원 후 자원 일치, 7↔10, 세금·증축·날짜·교역로 확인.
- 남은 문제는 웹 초기 로딩 시간과 장기 균형이다. 첫 Edge 테스트에서 시작 중 CDP 응답이 10초를 초과해 검사 제한을 45초로 조정했다. 다음은 여러 시드 초기 자원과 장기 균형 확인.

### 2026-12-23 · 3D-04

**완료**

- packages/atlas의 tools/districts.mjs, regions.mjs, trade_routes.mjs, game/atlas.gd, map_options.gd, terrain_land.gdshader 등에서 새 지도 14지역, 경계 상시 표시, 영토 국경 강조, 수도 왕관, 지역·나라별 교역과 수급·건설을 연결했다. 국가 가격은 지역 단순평균, 수량은 합계다. 해상은 공동 시장을 거친다. 지형 특성과 수도 특성은 시드로 정해 저장하고 생산량과 수익 예측에 적용한다.
- packages/sim/src의 allocation.ts, market.ts, tradingPosts.ts, policy.ts 등에서 가계 배분 법안과 낙찰가, 무역소 자동 성장, 육상·해상 운송을 처리한다. packages/client/src의 워커와 가계 지표도 변경했다. Atlas는 연구 대기 중 진행을 멈춘다. 조세와 투자는 별개 기술이며 game/tech_graph.gd에서 선행 경로를 표시한다.
- commands.ts, production.ts, economy.ts, tools/management.mjs, game/industry.gd, management.gd에서 동종 시설을 묶고 티어별 레벨을 분리한다. 고급품 시설은 별도 건물로 이전했다. 사용자 승급과 철거는 공사 대기열에서 처리하며 각각 신축 건설점의 50%, 20%를 쓴다. 완료 전에는 기존 레벨과 부지를 유지한다. Ctrl 또는 Shift 발주와 순서 화살표 끝 이동을 지원한다. 벌목장은 산림 한도를 그대로 적용하고 개요에 전체·여유 산림을 표시한다.

**검증**

- sim·client 타입 검사 통과. node --import tsx --test packages/atlas/tools/*.test.mjs 36건 통과. 실제 법안 심사 테스트는 세분화된 연구와 금융가 자산 비율 조건을 충족하도록 연구 순서와 관찰 기간을 조정했다. layers.test.mjs에서 부분 승급·저장 복원·철거·산림 예약과 국가별 합계, 배분 3종을 확인했다.
- Godot 웹 빌드와 UI 검사 실패 0건. 백그라운드 Edge 1366×800에서 지도 전환, 수도 노드 3개, 화면 회전·초기화, 한영 전환, 연구 제한, 세금·증축·날짜 진행, 새 게임, 14→7→14지역 복원을 확인했다. 추가로 browser_test.mjs --desktop --layers에서 로벤 강변 곡물 농장 Ctrl 클릭 후 저장된 대기열의 첫 항목에 신축이 추가되고 기존 공사 순서가 유지되는 것을 확인했다. 로컬 주소는 http://127.0.0.1:5207/ 이다.

**남은 문제**

- 기본 시드 52에서 자국에 항구 적합지가 없다. 과거 10지역 저장 경로와 변경 후 해양 매매 전 과정은 이번 브라우저 검사 범위에 포함되지 않았다. 비용과 지역 보너스의 장기 균형은 미검증이다.

**다음 한 가지**

- 자국에 적합지가 있는 시드에서 연안 항해술 연구, 부두 건설, 자동 무역소의 해양 시장 출하와 인수, 물량별 운송 정산을 장기 재생으로 검증한다.

### 2026-12-23 · 3D-05

**완료**

- packages/atlas/tools/paint.mjs, districts.mjs, trade_routes.mjs에서 두 주섬을 분리하고 각 섬의 시장 노드를 바다에 배치했다. game/atlas.gd, route_panel.gd와 tools/transit.mjs에서 시장 간 항로와 항구 연결을 구분한다. 이전 한 섬 저장은 tradeLinks.island가 없는 경우 기존 방식으로 재생성한다.
- packages/sim/src/market.ts, kingdoms.ts, commands.ts와 Atlas 법률·교역 화면에 상품별 관세, 원산국 예외, 수입 금지와 기본값 복원을 추가했다. 자기 시장을 먼저 청산하고 미충족 매입 목표만 옆 시장에서 채운다. 두 시장의 실효 가격을 처음부터 비교해 최저가 순으로 매입하는 방식은 제안 단계다.
- time_controls.gd의 수량 표시를 수급·건설, 교역, 산업에 적용했다. tools/numbers.test.mjs를 빌드 및 CI에서 실행하고 ui_test.gd에서 실제 수급 패널의 축약과 도움말을 확인한다.

**검증**

- sim·client 타입 검사와 Atlas Node 테스트 40건, Godot 웹 빌드 및 UI 테스트 통과. imports.test.mjs에서 원산국 관세 예외·복원, 수입 금지, 시장 간 운송 2구간 및 단일 관세를 재현했다. 백그라운드 Edge에서 두 섬, 나라별·지역별 지도, 수입 정책, 수급·건설, 한영 전환, 새 게임, 14→7→14 저장 복원 확인.

**남은 문제와 다음 한 가지**

- 시드 52의 실제 신규 캠페인에서 항해술 연구부터 부두 건설, 무역소 거래와 수익까지 장기간 관찰한다. 단기 체결 테스트는 재고와 항구를 준비한 상태에서 진행했다. 수치 정적 검사는 일반적인 직접 변환 패턴을 대상으로 하며 모든 동적 문자열을 판별하지 못한다.

### 2026-12-23 · 3D-06

**완료**

- 새 packages/atlas/tools/campaign.mjs에서 Atlas 신규 게임 초기화와 동일한 지도·자원·배분 설정으로 시드 52를 5년(1,800일) 진행한다. 자국은 연안 항해술 이후 연구 가능 목록의 첫 기술을 고른다. 비교 모드에서는 외국 두 정부에도 항해술 연구와 각국 첫 항구 적합지에 부두 1레벨 발주 명령을 내린다. 경제 규칙과 저장 형식은 유지했다.

**검증**

- 루트에서 node --import tsx packages/atlas/tools/campaign.mjs 통과. 자국 6번 지역에서 294일에 발주해 336일에 완공했다. 자국 출품량 30,588, 해상 매입 0, 외국 부두 존재 일수 0. 준공일부터 자국 부두 영업손익 −85,958, 해당 지역 무역소 +456,804.
- 같은 명령에 --partners 추가 실행 통과. 자국 338일 완공. 외국 부두가 하나 이상 있던 기간 457일. 도착지 기준 서부 시장 매입 876, 동부 283,399. 이 중 동→서 876, 서→동 646으로 2~3년 차에만 시장 간 거래 발생. 자국 부두 −80,409, 무역소 +888,271. 수치는 반올림했으며 손익은 매출에서 투입비와 임금을 뺀 합계로 건설비는 제외한다. 무역소는 육로 포함이며 출품량은 미판매분도 포함한다.
- node --import tsx --test packages/atlas/tools/imports.test.mjs 2건 통과. Node 시뮬레이션만 실행했다.

**남은 문제와 다음 한 가지**

- 비교 모드에서도 4~5년 차에 외국 부두와 해상 매입이 모두 사라졌다. 철거 원인은 미확인이다. 우선 기본 실행에서 외국 AI가 항해술 연구부터 최초 부두 발주까지 어느 단계에서 멈추는지 추적한다.

### 2026-12-23 · 3D-07

- 완료 — sim/src/data.ts, commands.ts, encyclopedia.ts와 atlas/game/route_panel.gd, tools/management.mjs, README.md, client/src/strings.ts의 한국어 표시를 ‘무역소’에서 ‘무역회사’로 변경했다. trading_post 식별자와 영문명, 생산 방식, 소유·건설 규칙은 유지했다.
- 검증 — Node에서 시설명과 교역·금고 백과사전 제목을 확인했다. imports.test.mjs와 transit.test.mjs 3건 통과. Godot 화면은 확인하지 않았다.
- 남은 문제와 다음 한 가지 — 3D-06에서 확인한 외국 부두 미건설 현상은 그대로다. 기본 캠페인에서 외국 AI의 최초 발주가 막히는 단계를 추적한다.

### 2026-12-23 · 3D-08

**완료**

- packages/sim/src/tradingPosts.ts, ai.ts에서 Atlas 민간 무역회사가 해상 가격 차이·관세·물량 또는 육상 운송 수요를 보고 첫 부두·역참을 발주한다. 외국 정부의 항해술 연구 평가에도 잠재 이익을 더한다. 적자 축소 판단에서 시설과 소유 무역회사의 손익 이동평균을 합산한다.
- commands.ts, production.ts, finance.ts에서 기존 funders와 owners로 공사비와 지분·배당을 연결했다. 예상 공사비 10% 이상 보유 시 발주하고 기존 미착수 일반 민간 공사보다 먼저 배정한다. 공사비가 영업자금을 소진해 멈추는 현상이 있어 금고 한도 60%를 공사비로 쓰지 않게 했다. 수동 건설은 유지했다.

**검증**

- node --import tsx packages/atlas/tools/campaign.mjs --auto 통과. 시드 52에서 자국은 항해술부터 연구하고 외국 연구와 모든 건설은 자율 결정했다. 6번 지역 301일 발주, 462일 완공. 외국 8·2·4번 지역 830·905·916일 완공. 각 지역 무역회사 지분 확인. 3년간 동→서 1,815, 서→동 354. 자국 항구 출품 11,263, 해상 매입 0. 완공 이후 자국 무역회사 영업손익 −680,756(육로 포함), 부두 −44,258. 공사비 별도.
- npm.cmd run typecheck -w @econ/sim 및 Atlas imports.test.mjs, transit.test.mjs 4건 통과. 기술·입지·자금·중복 발주 제한과 저장 복원 후 약정을 검사했다.

**남은 문제와 다음 한 가지**

- 신규 자동 투자는 최초 1레벨 대상이다. 후속 증설·승급 전용 판단은 추가하지 않았다. 역참 실건설과 장기 수익성, Godot 화면은 미검증이다. 우선 6번 지역의 3년 차 적자 원인을 거래별로 추적한다.

### 2026-12-23 · 3D-09

**완료**

- sim/src/types.ts, commands.ts, ai.ts에서 expand 명령을 제거했다. build가 지역·소유 회사·시설·방식에 맞는 건물을 찾아 레벨을 합친다. 기존 공사의 targetBuildingId는 유지한다. Atlas 시설 조작·공사 필터·번역·연결 코드와 기존 클라이언트의 BuildingControls, ConstructionProjects, strings도 건설로 통합했다.
- sim/src/tradingPosts.ts에서 현재 지역의 운송 능력과 수요를 바탕으로 티어별 한 레벨 건설과 한 레벨 승급의 추가 수익을 비교한다. 같은 지역·종류에 공사가 있으면 완공 후 다시 평가한다. 무역회사가 전부 소유한 시설은 일반 AI의 시설 운용·유보금 투자·과잉 철거에서 제외한다. 한 레벨이 기여하는 이익이 운영비보다 작고 시설 손익 이동평균도 적자인 상태가 26주 이어지면 한 레벨을 줄인다.
- 초기 실험에서 상대 항구가 열리기 전 490일에 부두를 또 발주해 3년 내 시장 간 거래가 없었다. 기존 부두가 있으면 해상 운송 수요 이동평균이 지역 명목 능력의 80% 이상일 때만 추가 능력의 가치를 인정하도록 조정했다.

**검증**

- Atlas tools/imports.test.mjs에서 수요를 설정해 역참 2레벨 건설·공사 중 중복 방지·1레벨만 증기 철도로 승급·지분 이전·적자 지속 후 한 레벨 철거를 확인했다. 별도 사례에서 기존 부두의 수요에 따른 추가 발주 여부를 확인했다. 이 검사는 공사점을 채워 완공 처리를 호출한다.
- Godot 4.7.2 헤드리스 UI 검사 실패 0건과 웹 빌드 통과. ui_test.gd에서 같은 건설 명령 전송과 공사 필터 통합을 검사했다.
- sim·client 타입 검사와 Atlas Node 테스트 43건 통과. node --import tsx packages/atlas/tools/campaign.mjs --auto 시드 52에서 3년 동안 자국 462일, 외국 830·905·915일 부두 완공. 동→서 1,604, 서→동 20,028. 자국 부두 준공 후 6번 지역 무역회사 −484,510(육로 포함), 부두 −54,850. 공사비 별도.

**남은 문제와 다음 한 가지**

- 장기 수익성은 미해결이다. 다음은 6번 지역의 3년 차 적자를 육로와 해상 매입·판매 및 미판매 손실로 구분해 추적한다.

### 2026-12-23 · 3D-10

**완료**

- Atlas tools/start.mjs, economy.mjs, campaign.mjs에서 게임과 검사가 신규 생성 경로를 공유한다. 적합지와 부지가 있는 왕국마다 수도 우선, 그다음 지역 순으로 국영 연안 부두 한 레벨을 준다. 기술 해금과 기존 저장은 유지했다. sim/src/ai.ts에서 대체 항구가 없을 때 AI가 마지막 국영 항구를 철거하지 않게 했다. 플레이어 직접 철거는 가능하다.
- 운송료는 기존 시장에서 무역회사 금고를 차감하고 실제 운송을 공급한 시설의 소속 회사 또는 국고로 지급한다. 건축사무소 수수료를 중복 부과하지 않는다. sim/src/economy.ts, client 소유주 표시와 Atlas tools/management.mjs, game/industry.gd에서 금융가로 분류되던 무역회사 지분을 구분하고 운송료 수입을 표시한다.
- Atlas game/tech_graph.gd, management.gd, language.gd와 tools/management.mjs에서 기술명 아래 대표 해금과 나머지 개수를 표시한다. 선택하면 건설·승급·정책과 생산 방식을 글자와 아이콘으로 보여 준다. 넓은 연결도에서는 선택 정보가 위에 고정된다. 건설과 T1 중복을 합쳤고 직접 해금이 없는 기술은 후속 연구 조건을 표시한다.

**검증**

- 시드 52에서 node --import tsx packages/atlas/tools/campaign.mjs --auto 실행. 국영 부두는 6·1·10번, 첫 해상 거래 4일, 첫 시장 간 거래 15일. 3년 누적 동→서 4,352, 서→동 21,740. 6번 지역 무역회사 +119,323(육상 포함), 부두 −112,214. 이전 조건은 --auto --no-ports로 실행한다. 이전 검사는 준공 이후부터 집계했으므로 손익 집계 기간이 다르다.
- sim·client 타입 검사, 헤드리스 Godot UI 및 웹 빌드 통과. imports.test.mjs에서 신규 부두·저장 복원·연구 전 건설 제한과 항구·역참 공공 및 민간 공급량 3대 1 정산을 확인했다. 백그라운드 Edge 1366×800에서 개량 농기구의 5개 승급 항목을 확인했다.
- Atlas Node 테스트 46건 통과. 최종 Edge 한영 전환에서 5개 승급 항목과 창 위치 유지 확인. 기존 React 클라이언트는 .tmp 사본을 제외하고 158건 중 157건 통과. uiRefresh.test.ts에서 기존 tailor 스프라이트 누락으로 1건 실패했다. 해당 스프라이트 파일은 변경하지 않았다.

**남은 문제와 다음 한 가지**

- 3년 누적 무역회사 손익은 흑자지만 3년 차만 보면 −548,004다. 6번 지역의 육상·해상 장부와 미판매 손실을 구분해 추적한다.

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

### 세션을 마칠 때

맨 위 재개 지점에 날짜, 작업 번호, 완료·진행 중·보류 상태, 다음 행동 한 가지를 적는다. 작업 기록에 변경 파일과 실제로 실행한 검증 결과를 추가한다. 중간에 멈춘 경우 재현 순서와 실패 원인, 아직 확인하지 않은 내용을 남긴다. 커밋했다면 해당 해시를 적고, 미커밋 작업이라면 새 파일을 포함한 위치를 남긴다.
