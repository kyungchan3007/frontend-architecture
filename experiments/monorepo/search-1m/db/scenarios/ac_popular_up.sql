-- psql -v keep_percent=10 로 실행. 기존 jamo 스냅샷에서 종류별 동일 비율을 남긴다.
-- 기존 전체 표는 보존. 비율 변경은 이 실험용 표만 원자적으로 교체한다.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE popular_config (keep_percent numeric CHECK (keep_percent > 0 AND keep_percent <= 100));
INSERT INTO popular_config VALUES (:'keep_percent');
DROP MATERIALIZED VIEW IF EXISTS autocomplete_terms_popular;
CREATE MATERIALIZED VIEW autocomplete_terms_popular AS
SELECT type, text, lower_text, pop, jamo_text
FROM (
  SELECT *, row_number() OVER (PARTITION BY type ORDER BY pop DESC, text) AS rank,
         count(*) OVER (PARTITION BY type) AS total
  FROM autocomplete_terms_jamo
) ranked
WHERE rank <= ceil(total * :keep_percent / 100.0);
CREATE UNIQUE INDEX autocomplete_terms_popular_key ON autocomplete_terms_popular (type, text);
CREATE INDEX autocomplete_terms_popular_prefix ON autocomplete_terms_popular (jamo_text text_pattern_ops);
COMMENT ON MATERIALIZED VIEW autocomplete_terms_popular IS :'keep_percent';
ANALYZE autocomplete_terms_popular;
COMMIT;
