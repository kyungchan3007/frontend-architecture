-- #90 자동완성 B안: 도서 표 + 접두 인덱스. 대소문자를 맞추려고 lower()에 건다
-- text_pattern_ops: LIKE 'q%'(앞부분 일치)에 인덱스를 쓰게 하는 연산자 클래스
CREATE INDEX IF NOT EXISTS books_title_lower_prefix ON books (lower(title) text_pattern_ops);
CREATE INDEX IF NOT EXISTS authors_name_lower_prefix ON authors (lower(name) text_pattern_ops);
ANALYZE books;
ANALYZE authors;
