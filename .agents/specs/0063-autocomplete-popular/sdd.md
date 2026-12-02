# 설계

## 무엇을 · 왜
- #90: 전체 jamo와 종류별 인기 상위 50%·10% 후보를 비교한다. 사용자 재실행 명령을 제공한다.
- 서명이나 Co-Authored-By를 넣지 않는다.

## 애매한 곳
- 가정: 제목·저자별 같은 비율 유지. 동점은 text 순서. 전체 검색과 기존 jamo는 보존.
- 기존 bench는 체크섬 고정이므로 수정하지 않고 scripts/에 실행 도구 추가.
- 후보 보존율은 기존 결과 대비이며 실제 사용자 검색 만족도가 아니다.

## 파일 계획
- .agents/specs/0063-autocomplete-popular/**
- experiments/monorepo/search-1m/app/lib/books.ts
- experiments/monorepo/search-1m/compose.yaml
- experiments/monorepo/search-1m/db/scenarios/ac_popular_up.sql
- experiments/monorepo/search-1m/db/scenarios/ac_popular_down.sql
- experiments/monorepo/search-1m/scripts/popular.mjs
- experiments/monorepo/search-1m/results/scenarios/autocomplete-popular.md
- experiments/monorepo/search-1m/results/raw/popular-*/**

## 계획 밖 변경 이유
- 기존 미추적 파일은 유지한다.

## 완료 기준
- [x] 상위 후보 모드와 재실행 도구
- [x] 후보 누락·크기·속도 비교 방법
- [x] 타입 검사 및 가능한 DB/API 검증
- [x] bash .agents/checks.sh PASS

## 허점
- 시작 시 Docker daemon이 꺼져 있음. 실행 가능 여부를 확인한다.

## 구조와 계약
- AUTOCOMPLETE_MODE=popular는 기존 autocompleteJamo 쿼리의 표 이름만 고정 허용값으로 바꾼다.
- row_number/count를 type별로 계산해 비율만큼 저장. 표 교체는 한 트랜잭션이고 전체 jamo를 변경하지 않는다.
- DB unique(type,text), prefix(jamo_text text_pattern_ops)를 기존 jamo와 동일하게 사용.
- scripts/popular.mjs는 고정 bench 밖의 오케스트레이션. snapshot은 동일 973개 고유 입력의 API 결과를 저장한다.
- measure는 기존 k6 10/50 RPS·30s 예열·2m 측정, smoke는 5s/10s 검증이며 성능 결론에 쓰지 않는다.
- 후보 손실은 text 기준. 단순 비율과 원래 트래픽 빈도 가중 비율을 함께 출력한다.

## Full 전환 이유
재현 도구와 검증 원본까지 포함해 변경 파일이 10개를 넘으므로 prd·sdd·trace를 추가했다.
