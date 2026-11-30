-- #90 자동완성 C안 + 자모 되돌리기
DROP MATERIALIZED VIEW IF EXISTS autocomplete_terms_jamo;
DROP FUNCTION IF EXISTS jamo(text);
