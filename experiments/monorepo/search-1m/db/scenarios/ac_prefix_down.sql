-- #90 자동완성 B안 되돌리기
DROP INDEX IF EXISTS books_title_lower_prefix;
DROP INDEX IF EXISTS authors_name_lower_prefix;
ANALYZE books;
ANALYZE authors;
