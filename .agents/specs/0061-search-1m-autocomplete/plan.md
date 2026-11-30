# 계획

## 무엇을 · 왜
- #90 (#88 1단계): 100만 건에서 자동완성 구조 비교. 후보 찾는 곳(도서 표 + 접두 인덱스 vs 전용 표) · 요청 줄이기(debounce만 vs + 취소) · 자모 검색(DB 흉내)
- 결정 목록은 #90 본문

## 애매한 곳
- 기준선은 다시 재지 않고 실행 계획(EXPLAIN)과 예전 측정값으로 근거만 (확인됨)
- B안 인덱스: lower(title) · lower(name) text_pattern_ops, 쿼리도 lower(x) LIKE lower(q)||'%' (확인됨)
- B안 정렬: 앞부분이 맞는 것을 전부 모아 정확히 같은 것 → 인기순 10개, 저자 인기도는 책 인기도 합 (확인됨)
- 방식은 설정으로 고름: AUTOCOMPLETE_MODE=baseline | prefix (| table), 기준선 코드는 지우지 않음 (확인됨)
- DB 변경은 db/scenarios/ac_*_up.sql · _down.sql 로 짝을 맞춤 (가정)
- 검색창: AUTOCOMPLETE_CLIENT=baseline | debounce | cancel, 한글 조합 중에도 debounce로 요청 (확인됨: 지금 고치자)
- C안: 모든 제목 · 저자를 담은 구체화된 뷰 autocomplete_terms, REFRESH CONCURRENTLY로 갱신 (확인됨: A 전부 담기, B 구체화된 뷰)
- 자모: DB 함수 jamo() 하나로 저장 · 입력을 두벌식 누르는 순서로 쪼갬, 자모용 표 autocomplete_terms_jamo를 따로, AUTOCOMPLETE_MODE=jamo (확인됨: A 자모 분해, A DB 함수 하나, B 따로 만들기)

## 파일 계획
- experiments/monorepo/search-1m/app/lib/books.ts
- experiments/monorepo/search-1m/compose.yaml
- experiments/monorepo/search-1m/db/scenarios/**
- experiments/monorepo/search-1m/results/**
- experiments/monorepo/search-1m/app/**
- .agents/specs/0061-search-1m-autocomplete/**

## 계획 밖 변경 이유

## 완료 기준
- [ ] bash .agents/checks.sh PASS
- [ ] B · C · 자모 측정과 비교
- [ ] 프론트 요청 줄이기 비교

## 허점
- DB 컨테이너의 /db 마운트에 새로 만든 db/scenarios 폴더가 보이지 않아(psql -f 실패), SQL을 표준 입력으로 넣음
