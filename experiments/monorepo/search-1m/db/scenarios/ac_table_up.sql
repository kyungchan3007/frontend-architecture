-- #90 자동완성 C안: 자동완성 전용 표 (구체화된 뷰)
-- 제목 · 저자 이름을 겹치지 않게 모으고, 인기도를 미리 계산해 둔다
--   제목: 같은 제목 중 가장 인기 있는 책의 인기도 / 저자: 그 저자 책들의 인기도 합
-- 요청마다 표를 이어 붙여 계산하던 B안의 저자 쿼리를 미리 계산으로 바꾸는 것이 핵심
CREATE MATERIALIZED VIEW IF NOT EXISTS autocomplete_terms AS
  SELECT 'title'::text AS type, title AS text, lower(title) AS lower_text, max(popularity)::bigint AS pop
  FROM books GROUP BY title
  UNION ALL
  SELECT 'author'::text, a.name, lower(a.name), sum(b.popularity)::bigint
  FROM authors a
  JOIN book_authors ba ON ba.author_id = a.id
  JOIN books b ON b.id = ba.book_id
  GROUP BY a.name;

-- REFRESH ... CONCURRENTLY(새로 고치는 동안에도 읽기 가능)는 고유 인덱스가 있어야 한다
CREATE UNIQUE INDEX IF NOT EXISTS autocomplete_terms_key ON autocomplete_terms (type, text);
-- 앞부분 일치용 접두 인덱스
CREATE INDEX IF NOT EXISTS autocomplete_terms_prefix ON autocomplete_terms (lower_text text_pattern_ops);
ANALYZE autocomplete_terms;
