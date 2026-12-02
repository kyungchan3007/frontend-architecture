import { dq } from "./diag";
import { coverFor } from "./hash";

export const PAGE_SIZE = 20;

export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, "\\$&");
}

export type AutocompleteItem = { type: "title" | "author"; text: string };

// 자동완성 방식 (#90). 같은 코드로 번갈아 측정하려고 설정으로 고른다. 기준선은 지우지 않고 남긴다
// - baseline: 기준선 (제목 · 저자 ILIKE 'q%', 인덱스 없음, 정렬 없음)
// - prefix: 도서 표 + lower() 접두 인덱스, 앞부분이 맞는 것을 전부 모아 "정확히 같은 것 → 인기순" 10개
//   (DB: db/scenarios/ac_prefix_up.sql)
// - table: 자동완성 전용 표(구체화된 뷰), 인기도를 미리 계산해 둠 (DB: db/scenarios/ac_table_up.sql)
// - jamo: table + 자모 칸. 치는 도중의 글자("팡")로도 찾음 (DB: db/scenarios/ac_jamo_up.sql)
// - popular: jamo와 같은 검색·정렬, 제목·저자별 인기 상위 비율만 저장 (ac_popular_up.sql)
export type AutocompleteMode = "baseline" | "prefix" | "table" | "jamo" | "popular";
const MODES: AutocompleteMode[] = ["baseline", "prefix", "table", "jamo", "popular"];
export const AUTOCOMPLETE_MODE: AutocompleteMode = MODES.includes(process.env.AUTOCOMPLETE_MODE as AutocompleteMode)
  ? (process.env.AUTOCOMPLETE_MODE as AutocompleteMode)
  : "baseline";
export const AUTOCOMPLETE_LIMIT = 10;

export async function autocomplete(q: string): Promise<{ query: string; items: AutocompleteItem[] }> {
  if (!q) return { query: q, items: [] };
  if (AUTOCOMPLETE_MODE === "prefix") return autocompletePrefix(q);
  if (AUTOCOMPLETE_MODE === "table") return autocompleteTable(q);
  if (AUTOCOMPLETE_MODE === "jamo" || AUTOCOMPLETE_MODE === "popular") return autocompleteJamo(q);
  return autocompleteBaseline(q);
}

// jamo: 입력도 같은 DB 함수 jamo()로 쪼개서 자모 칸의 앞부분과 비교한다 (저장 · 입력 규칙을 한 곳에)
// LIKE의 특수 문자(\ % _)는 쪼갠 뒤에 escape 한다. 정확히 같은 것 → 인기순은 table과 같다
async function autocompleteJamo(q: string): Promise<{ query: string; items: AutocompleteItem[] }> {
  const lowered = q.toLowerCase();
  const rows = await dq<{ type: "title" | "author"; text: string }>(
    AUTOCOMPLETE_MODE === "popular" ? "인기 상위 자모 후보" : "자모 표 후보",
    `SELECT type, text FROM ${AUTOCOMPLETE_MODE === "popular" ? "autocomplete_terms_popular" : "autocomplete_terms_jamo"}
     WHERE jamo_text LIKE replace(replace(replace(jamo($1), '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%'
     ORDER BY lower_text = $1 DESC, pop DESC, text
     LIMIT ${AUTOCOMPLETE_LIMIT * 2}`,
    [lowered],
  );
  const seen = new Set<string>();
  const items: AutocompleteItem[] = [];
  for (const r of rows.rows) {
    if (seen.has(r.text)) continue;
    seen.add(r.text);
    items.push({ type: r.type, text: r.text });
  }
  return { query: q, items: items.slice(0, AUTOCOMPLETE_LIMIT) };
}

// table: 전용 표 하나에서 찾는다. 저자 인기도 합을 미리 계산해 두어, prefix의 표 세 개 잇기가 없다
// 제목과 저자가 같은 글자면(예: 한강) 정렬 뒤 하나만 남기려고 넉넉히 가져온다
async function autocompleteTable(q: string): Promise<{ query: string; items: AutocompleteItem[] }> {
  const lowered = q.toLowerCase();
  const rows = await dq<{ type: "title" | "author"; text: string }>(
    "전용 표 후보",
    `SELECT type, text FROM autocomplete_terms
     WHERE lower_text LIKE $1
     ORDER BY lower_text = $2 DESC, pop DESC, text
     LIMIT ${AUTOCOMPLETE_LIMIT * 2}`,
    [escapeLike(lowered) + "%", lowered],
  );
  const seen = new Set<string>();
  const items: AutocompleteItem[] = [];
  for (const r of rows.rows) {
    if (seen.has(r.text)) continue;
    seen.add(r.text);
    items.push({ type: r.type, text: r.text });
  }
  return { query: q, items: items.slice(0, AUTOCOMPLETE_LIMIT) };
}

// prefix: 접두 인덱스(lower(x) text_pattern_ops)는 LIKE 'q%'에만 쓰여서, 대소문자는 양쪽을 lower()로 맞춘다
// 같은 제목 · 저자 이름이 여러 권이면 한 번만 보여 주고, 인기도는 제목은 가장 높은 책, 저자는 그 저자 책들의 합
async function autocompletePrefix(q: string): Promise<{ query: string; items: AutocompleteItem[] }> {
  const lowered = q.toLowerCase();
  const pattern = escapeLike(lowered) + "%";
  const titles = await dq<{ text: string; exact: boolean; pop: string }>(
    "제목 후보",
    `SELECT title AS text, lower(title) = $2 AS exact, max(popularity) AS pop
     FROM books WHERE lower(title) LIKE $1
     GROUP BY title
     ORDER BY exact DESC, pop DESC, title
     LIMIT ${AUTOCOMPLETE_LIMIT}`,
    [pattern, lowered],
  );
  const authors = await dq<{ text: string; exact: boolean; pop: string }>(
    "저자 후보",
    `SELECT a.name AS text, lower(a.name) = $2 AS exact, sum(b.popularity) AS pop
     FROM authors a
     JOIN book_authors ba ON ba.author_id = a.id
     JOIN books b ON b.id = ba.book_id
     WHERE lower(a.name) LIKE $1
     GROUP BY a.name
     ORDER BY exact DESC, pop DESC, a.name
     LIMIT ${AUTOCOMPLETE_LIMIT}`,
    [pattern, lowered],
  );
  const merged = [
    ...titles.rows.map((r) => ({ type: "title" as const, text: r.text, exact: r.exact, pop: Number(r.pop) })),
    ...authors.rows.map((r) => ({ type: "author" as const, text: r.text, exact: r.exact, pop: Number(r.pop) })),
  ].sort((a, b) => Number(b.exact) - Number(a.exact) || b.pop - a.pop);
  const seen = new Set<string>();
  const items: AutocompleteItem[] = [];
  for (const it of merged) {
    if (seen.has(it.text)) continue;
    seen.add(it.text);
    items.push({ type: it.type, text: it.text });
  }
  return { query: q, items: items.slice(0, AUTOCOMPLETE_LIMIT) };
}

async function autocompleteBaseline(q: string): Promise<{ query: string; items: AutocompleteItem[] }> {
  const pattern = escapeLike(q) + "%";
  const titles = await dq<{ title: string }>(
    "제목 후보",
    "SELECT title FROM books WHERE title ILIKE $1 LIMIT 10",
    [pattern],
  );
  const authors = await dq<{ name: string }>(
    "저자 후보",
    "SELECT name FROM authors WHERE name ILIKE $1 LIMIT 10",
    [pattern],
  );
  const merged: AutocompleteItem[] = [
    ...titles.rows.map((r) => ({ type: "title" as const, text: r.title })),
    ...authors.rows.map((r) => ({ type: "author" as const, text: r.name })),
  ];
  const seen = new Set<string>();
  const items: AutocompleteItem[] = [];
  for (const it of merged) {
    if (seen.has(it.text)) continue;
    seen.add(it.text);
    items.push(it);
  }
  return { query: q, items: items.slice(0, 10) };
}

export type SearchParams = { q: string; kdc?: string; sort?: string; page?: number };
export type SearchItem = {
  id: string;
  title: string;
  subtitle: string | null;
  authors: string[];
  publisher: string | null;
  year: number | null;
  cover: string;
};
export type SearchResult = { query: string; page: number; total: number; items: SearchItem[] };

export async function searchBooks(params: SearchParams): Promise<SearchResult> {
  const q = params.q ?? "";
  const page = Math.max(1, Math.floor(Number(params.page) || 1));
  if (!q) return { query: q, page, total: 0, items: [] };

  const contains = "%" + escapeLike(q) + "%";
  const prefix = escapeLike(q) + "%";
  const kdc = params.kdc && /^\d$/.test(params.kdc) ? params.kdc : null;

  const where: string[] = [
    `(b.title ILIKE $1 OR EXISTS (
       SELECT 1 FROM book_authors ba JOIN authors a ON a.id = ba.author_id
       WHERE ba.book_id = b.id AND a.name ILIKE $1))`,
  ];
  const values: unknown[] = [contains];
  if (kdc) {
    values.push(kdc + "%");
    where.push(`b.kdc LIKE $${values.length}`);
  }
  const whereSql = where.join(" AND ");

  const countRes = await dq<{ count: string }>(
    "COUNT",
    `SELECT COUNT(*) AS count FROM books b WHERE ${whereSql}`,
    values,
  );
  const total = Number(countRes.rows[0].count);

  let orderBy: string;
  const listValues = [...values];
  if (params.sort === "popular") {
    orderBy = "b.popularity DESC, b.id";
  } else if (params.sort === "latest") {
    orderBy = "b.year DESC NULLS LAST, b.id";
  } else {
    listValues.push(q, prefix);
    const k = listValues.length;
    orderBy = `CASE WHEN b.title = $${k - 1} THEN 0 WHEN b.title ILIKE $${k} THEN 1 ELSE 2 END, b.popularity DESC, b.id`;
  }
  listValues.push(PAGE_SIZE, (page - 1) * PAGE_SIZE);
  const n = listValues.length;
  const rows = await dq<{
    id: string;
    title: string;
    subtitle: string | null;
    publisher: string | null;
    year: number | null;
  }>(
    "목록",
    `SELECT b.id, b.title, b.subtitle, b.publisher, b.year
     FROM books b WHERE ${whereSql}
     ORDER BY ${orderBy}
     LIMIT $${n - 1} OFFSET $${n}`,
    listValues,
  );

  const ids = rows.rows.map((r) => r.id);
  const authorMap = new Map<string, string[]>();
  if (ids.length) {
    const ar = await dq<{ book_id: string; name: string }>(
      "저자",
      `SELECT ba.book_id, a.name FROM book_authors ba JOIN authors a ON a.id = ba.author_id
       WHERE ba.book_id = ANY($1) ORDER BY ba.book_id, ba.position`,
      [ids],
    );
    for (const r of ar.rows) {
      const list = authorMap.get(r.book_id) ?? [];
      list.push(r.name);
      authorMap.set(r.book_id, list);
    }
  }

  return {
    query: q,
    page,
    total,
    items: rows.rows.map((r) => ({
      id: r.id,
      title: r.title,
      subtitle: r.subtitle,
      authors: authorMap.get(r.id) ?? [],
      publisher: r.publisher,
      year: r.year,
      cover: coverFor(r.id),
    })),
  };
}

export type Book = {
  id: string;
  title: string;
  subtitle: string | null;
  publisher: string | null;
  year: number | null;
  kdc: string | null;
  series: string | null;
  volume: string | null;
  description: string | null;
  toc: string | null;
  keywords: string[] | null;
  isbn: string[] | null;
  popularity: number;
  authors: string[];
  cover: string;
};

export async function getBook(id: string): Promise<Book | null> {
  const res = await dq(
    "도서(저자 조인 포함)",
    `SELECT b.*, COALESCE(array_agg(a.name ORDER BY ba.position) FILTER (WHERE a.name IS NOT NULL), '{}') AS authors
     FROM books b
     LEFT JOIN book_authors ba ON ba.book_id = b.id
     LEFT JOIN authors a ON a.id = ba.author_id
     WHERE b.id = $1
     GROUP BY b.id`,
    [id],
  );
  if (!res.rows.length) return null;
  return { ...res.rows[0], cover: coverFor(id) } as Book;
}

export type Review = { id: string; rating: number; body: string; created_at: string };
export type ReviewResult = { avg: number | null; count: number; items: Review[] };

export async function getReviews(id: string): Promise<ReviewResult> {
  const list = await dq(
    "리뷰 목록",
    "SELECT id, rating, body, created_at FROM reviews WHERE book_id = $1 ORDER BY created_at DESC LIMIT 20",
    [id],
  );
  const agg = await dq<{ avg: string | null; count: string }>(
    "리뷰 집계",
    "SELECT AVG(rating) AS avg, COUNT(*) AS count FROM reviews WHERE book_id = $1",
    [id],
  );
  const avg = agg.rows[0].avg === null ? null : Number(agg.rows[0].avg);
  return {
    avg,
    count: Number(agg.rows[0].count),
    items: list.rows.map((r) => ({
      id: String(r.id),
      rating: r.rating,
      body: r.body,
      created_at: new Date(r.created_at).toISOString(),
    })),
  };
}

export type Recommendation = { id: string; title: string; cover: string };

export async function getRecommendations(id: string): Promise<{ items: Recommendation[] }> {
  const res = await dq<{ id: string; title: string }>(
    "추천",
    `SELECT id, title FROM books
     WHERE left(kdc, 1) = (SELECT left(kdc, 1) FROM books WHERE id = $1) AND id <> $1
     ORDER BY popularity DESC LIMIT 6`,
    [id],
  );
  return { items: res.rows.map((r) => ({ id: r.id, title: r.title, cover: coverFor(r.id) })) };
}
