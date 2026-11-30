-- #90 자동완성 C안 + 자모: 치는 도중의 글자("팡" = ㅍㅏㅇ)로도 "파이썬"(ㅍㅏㅇㅣㅆㅓㄴ)을 찾게 한다
-- 규칙은 두벌식 자판에서 누르는 순서: 겹모음(ㅘ → ㅗㅏ) · 겹받침(ㄳ → ㄱㅅ)도 나눈다. 쌍자음(ㄲ)은 한 번 누르므로 그대로
-- 저장(전용 표)과 입력(검색할 때) 모두 이 함수 하나로 쪼개서 규칙이 어긋나지 않게 한다
CREATE OR REPLACE FUNCTION jamo(t text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
  cho  text[] := ARRAY['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
  jung text[] := ARRAY['ㅏ','ㅐ','ㅑ','ㅒ','ㅓ','ㅔ','ㅕ','ㅖ','ㅗ','ㅗㅏ','ㅗㅐ','ㅗㅣ','ㅛ','ㅜ','ㅜㅓ','ㅜㅔ','ㅜㅣ','ㅠ','ㅡ','ㅡㅣ','ㅣ'];
  jong text[] := ARRAY['','ㄱ','ㄲ','ㄱㅅ','ㄴ','ㄴㅈ','ㄴㅎ','ㄷ','ㄹ','ㄹㄱ','ㄹㅁ','ㄹㅂ','ㄹㅅ','ㄹㅌ','ㄹㅍ','ㄹㅎ','ㅁ','ㅂ','ㅂㅅ','ㅅ','ㅆ','ㅇ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
  out text := '';
  ch text;
  c int;
BEGIN
  FOREACH ch IN ARRAY regexp_split_to_array(t, '') LOOP
    c := ascii(ch);
    IF c BETWEEN 44032 AND 55203 THEN            -- 완성형 한글 (가 ~ 힣)
      c := c - 44032;
      out := out || cho[c / 588 + 1] || jung[(c % 588) / 28 + 1] || jong[c % 28 + 1];
    ELSE                                          -- 따로 친 자모(입력 중)의 겹글자도 나눈다
      out := out || CASE ch
        WHEN 'ㄳ' THEN 'ㄱㅅ' WHEN 'ㄵ' THEN 'ㄴㅈ' WHEN 'ㄶ' THEN 'ㄴㅎ' WHEN 'ㄺ' THEN 'ㄹㄱ'
        WHEN 'ㄻ' THEN 'ㄹㅁ' WHEN 'ㄼ' THEN 'ㄹㅂ' WHEN 'ㄽ' THEN 'ㄹㅅ' WHEN 'ㄾ' THEN 'ㄹㅌ'
        WHEN 'ㄿ' THEN 'ㄹㅍ' WHEN 'ㅀ' THEN 'ㄹㅎ' WHEN 'ㅄ' THEN 'ㅂㅅ'
        WHEN 'ㅘ' THEN 'ㅗㅏ' WHEN 'ㅙ' THEN 'ㅗㅐ' WHEN 'ㅚ' THEN 'ㅗㅣ' WHEN 'ㅝ' THEN 'ㅜㅓ'
        WHEN 'ㅞ' THEN 'ㅜㅔ' WHEN 'ㅟ' THEN 'ㅜㅣ' WHEN 'ㅢ' THEN 'ㅡㅣ'
        ELSE ch END;
    END IF;
  END LOOP;
  RETURN out;
END;
$$;

-- C안 전용 표(autocomplete_terms)에서 자모 칸만 더한 표. C안 표는 그대로 두고 나란히 비교하려고 따로 둔다
-- C안 표를 먼저 새로 고친 뒤 이 표를 새로 고쳐야 한다
CREATE MATERIALIZED VIEW IF NOT EXISTS autocomplete_terms_jamo AS
  SELECT type, text, lower_text, pop, jamo(lower_text) AS jamo_text FROM autocomplete_terms;

CREATE UNIQUE INDEX IF NOT EXISTS autocomplete_terms_jamo_key ON autocomplete_terms_jamo (type, text);
CREATE INDEX IF NOT EXISTS autocomplete_terms_jamo_prefix ON autocomplete_terms_jamo (jamo_text text_pattern_ops);
ANALYZE autocomplete_terms_jamo;
