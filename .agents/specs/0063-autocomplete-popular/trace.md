# 추적

| 요구 | 구현 | 검증 |
|---|---|---|
| 인기 후보 제한 | ac_popular_up.sql | 50% 제목 401234·저자 150714 확인 |
| 같은 검색 규칙 | books.ts의 공유 jamo 쿼리 | production build·타입 검사 PASS, API 973개 스냅샷 |
| 후보 손실 | popular.mjs snapshot/compare | 50% 보존율 94.54%, 빈 결과 증가 14개 |
| 정식 재측정 | popular.mjs measure | 기존 bench 체크섬 일치, 10/50 RPS smoke 오류·dropped 0, DB 쿼리로 popular 확인 |
| 사용자가 실행 | autocomplete-popular.md | 실제 동일 명령으로 준비·전환·스냅샷 실행 |

## 검증 한계
- 정식 2분 성능 측정은 사용자 실행 명령으로 제공한다. smoke 수치를 성능 결론에 쓰지 않는다.
- 기존 0062 기록과 research 미추적 파일은 이번 작업 이전부터 존재.

## 최종 검증
- 10% 후보 110390개, 33.3MiB. 973개 입력 보존율 72.84%, 빈 결과 증가 60개.
- Docker production build(타입 검사 포함), bench 체크섬, node 문법, git diff --check 통과.
- LOOP=full bash .agents/checks.sh ALL PASS. main에서는 작업 기록·범위 자동 검사가 생략됨. 파일 계획과 변경을 별도 대조함.
- 브라우저 E2E 및 정식 2분 k6 비교는 이번에 실행하지 않음. API 스냅샷과 5초 예열/10초 본측정 smoke로 검증함.
