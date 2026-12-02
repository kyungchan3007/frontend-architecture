# 인기 상위 후보만 담기 (#90)

## 비교 설계

기존 **jamo 전체 후보**와 **제목·저자 각각 인기 상위 50%, 10%**를 비교한다.
검색어 분해·접두 인덱스·정렬(정확히 같은 것 → 인기순)·중복 제거·10개 제한은 같다.
바꾸는 것은 저장된 후보 수뿐이다. `AUTOCOMPLETE_MODE=popular`로 선택한다.

- 제목 인기도는 책 인기도 최댓값, 저자는 그 저자 책 인기도 합이다. 척도가 달라 종류별로 자른다.
- 동점은 text 순서로 자르고, 종류별 `ceil(전체 수 × 비율)`개를 남긴다.
- 인기 낮은 정확 일치 후보도 빠질 수 있다. 자동완성 후보가 없어도 전체 검색 DB에는 남는다.
- 검색 로그가 없는 실험이므로 **속도 향상과 후보 손실의 교환 관계**를 보며 사용자 만족도를 주장하지 않는다.

| 지표 | 확인 방법 |
|---|---|
| 응답 시간·오류·밀린 요청 | 기존 k6: 10·50 RPS, 예열 30초, 본측정 2분, 조건별 1회 |
| 제목·저자 후보 수 | `prepare` 출력, 각 실행의 experiment.json |
| 표·인덱스 크기 | 바이트 단위로 별도·합계 기록 |
| 생성 시간 | `prepare`의 build_ms (순위 계산·표 생성·인덱스·ANALYZE 포함) |
| 기존 상위 10개 보존율 | 같은 입력의 전체 jamo 응답 중 축소 모드에 남은 text 비율 |
| 빈 결과 증가 | 전체에는 후보가 있었지만 축소 후 0개인 입력 수 |
| 누락 사례 | compare의 changes에 입력·그룹·빠진 후보·남은 후보 |

품질 입력은 고정된 `bench/queries.json` 자동완성 트래픽을 글자별 접두어로 펼친다.
중복 입력은 한 번 호출하되 빈도 가중치도 기록한다. 수동 자모·특수문자 입력을 추가한다.
단순 보존율은 고유 입력 전체, traffic_weighted_retention은 원래 트래픽의 입력 빈도로 가중한다.
본문 검색 결과 품질이나 전체 DB의 모든 검색어를 평가한 수치는 아니다.

## 처음 한 번 준비

Docker Desktop을 실행한 뒤 아래 명령을 복사한다. 이미 도서 데이터·C안·jamo 표가 있는 어제 환경 기준이다.

```bash
cd /Users/chan/Documents/develop/ontology/frontend-agent-bench/experiments/monorepo/search-1m
docker compose up -d --wait db
docker compose build web
node bench/run.mjs check
```

기존 bench/와 체크섬은 변경하지 않는다. 새 코드를 반영하려면 web 빌드가 필요하다.
DB에 `autocomplete_terms_jamo`가 없다면 기존 C안·jamo 준비부터 해야 한다. 이 도구는 원본 도서를 새로 가져오지 않는다.

## 직접 화면 비교

```bash
# 인기 10% 표 준비: 기존 전체 표는 그대로 둔다
node scripts/popular.mjs prepare 10

# 전체 후보 화면
node scripts/popular.mjs use jamo
# http://localhost:3000 에서 한, 한강, 한가, 팡, 파이썬 등을 입력

# 같은 화면에서 인기 10%로 전환; 브라우저 새로고침 후 같은 입력
node scripts/popular.mjs use popular

# 인기 50%로 바꿔 비교
node scripts/popular.mjs prepare 50
node scripts/popular.mjs use popular
```

`prepare`는 실험용 popular 표 하나를 교체한다. 측정 중에는 실행하지 않는다.
두 모드 모두 프론트는 cancel, 진단 패널은 꺼짐으로 통일한다.

## 후보 누락과 정식 속도 측정

아래는 한 터미널에서 위부터 순서대로 실행한다. 3조건 × 2부하라 약 15~20분 걸릴 수 있다.
새 이름으로 저장해 어제 결과나 이전 측정을 덮어쓰지 않는다.

```bash
popular_run=$(date +%Y%m%d-%H%M%S)

node scripts/popular.mjs prepare 50
node scripts/popular.mjs snapshot jamo "$popular_run-full-quality"
node scripts/popular.mjs measure jamo "$popular_run-full-speed"

node scripts/popular.mjs snapshot popular "$popular_run-50-quality"
node scripts/popular.mjs measure popular "$popular_run-50-speed"
node scripts/popular.mjs compare "$popular_run-full-quality" "$popular_run-50-quality"

node scripts/popular.mjs prepare 10
node scripts/popular.mjs snapshot popular "$popular_run-10-quality"
node scripts/popular.mjs measure popular "$popular_run-10-speed"
node scripts/popular.mjs compare "$popular_run-full-quality" "$popular_run-10-quality"

# 화면을 원래 전체 jamo 모드로 복귀
node scripts/popular.mjs use jamo
```

측정 도구가 컨테이너를 다시 만들 때도 선택 모드가 유지되도록 스크립트가 환경 변수를 전달한다.
각 실행 직전에 실제 web 환경 변수도 확인한다. 측정 중 브라우저를 조작하거나 다른 부하를 주지 않는다.
수치가 흔들리면 새 이름으로 같은 순서를 다시 재고, 실행 순서도 바꿔 확인한다.

결과 위치:

- `results/raw/popular-<이름>/experiment.json`: 모드·유지 비율·종류별 후보 수·크기·git 상태
- `results/raw/popular-<이름>/candidates.json`: 각 입력의 API 후보
- `results/raw/popular-<이름>/autocomplete/warm/summary.json`: RPS별 p50(med)·p95·오류율·dropped
- 그 아래 `rps-*/run-1/pg_stat_statements.json`: 실제 조회한 표 확인

popular 측정 SQL에는 `autocomplete_terms_popular`, 전체 측정에는 `autocomplete_terms_jamo`가 있어야 한다.
compare의 보존율은 0~1이므로 0.95는 95%다. 빨라져도 후보 누락이 크면 더 좋은 구조로 결론 내리지 않는다.

## 갱신과 되돌리기

원본이 바뀌면 C안 → 전체 jamo → popular 순서로 갱신해야 한다. 조건 비교 중에는 원본을 고정한다.
현재 비율을 유지해 갱신하려면:

```bash
docker compose exec -T db psql -X -U bench -d books -v ON_ERROR_STOP=1 -c 'REFRESH MATERIALIZED VIEW CONCURRENTLY autocomplete_terms_popular;'
```

전체 jamo가 먼저 최신 상태여야 한다. 비율을 바꾸려면 `prepare 10` 또는 `prepare 50`을 다시 쓴다.
실험용 표를 지우려면 먼저 `use jamo`로 전환한 뒤:

```bash
docker compose exec -T db psql -X -U bench -d books -v ON_ERROR_STOP=1 < db/scenarios/ac_popular_down.sql
```

비교를 위해 전체·축소 표를 함께 보관하므로 실제 DB 디스크 사용량은 둘의 합이다.
축소 표 하나의 크기를 전체 저장소 절감량으로 해석하지 않는다.

SQL 참고: [PostgreSQL 17 materialized view](https://www.postgresql.org/docs/17/sql-creatematerializedview.html),
[갱신 조건](https://www.postgresql.org/docs/17/sql-refreshmaterializedview.html).

## 2026-12-01 실제 후보·크기 확인

동일한 973개 고유 입력으로 API 응답을 저장해 비교했다. 전체 jamo에서 후보가 있던 입력은 914개다.

| 조건 | 후보 수 | 표+인덱스 등 총 크기 (MiB) | 기존 후보 보존율 | 트래픽 가중 보존율 | 후보가 0개로 바뀐 입력 |
|---|---:|---:|---:|---:|---:|
| 전체 jamo | 1,103,895 | 338.9 | 100% | 100% | 0 |
| 종류별 상위 50% | 551,948 | 166.5 | 94.54% | 94.55% | 14 |
| 종류별 상위 10% | 110,390 | 33.3 | 72.84% | 81.77% | 60 |

- 생성 시간: 50% 166.7초, 10% 128.0초. 전체 후보에서 순위를 구하는 비용은 축소해도 필요하다.
- 50%에서도 `켈러` 후보가 전부 사라졌다. 10%에서는 `위한`도 빈 결과가 됐다.
- 원본: `results/raw/popular-verify-full`, `popular-verify-50`, `popular-verify-10`.
- `comparison.json`에 누락 사례 전체가 있다. 기존 후보를 얼마나 보존하는지의 측정이지 검색 만족도 점수는 아니다.
- `popular-verify-10-smoke`는 실행 경로 검증용 짧은 k6(예열 5초, 본측정 10초)다. 어제의 2분 측정과 속도를 비교하지 않는다.
- 정식 속도 비교는 위의 measure 명령으로 전체·50%·10%를 같은 조건에서 실행한다.
