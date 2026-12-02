// bench/는 체크섬을 유지하고, 모드 전환·후보 보존율만 밖에서 측정한다.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, arg, label] = process.argv.slice(2);
const run = (bin, args, opts = {}) => execFileSync(bin, args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...opts });
const docker = (args, opts) => run('docker', ['compose', ...args], opts);
const sql = query => docker(['exec', '-T', 'db', 'psql', '-X', '-U', 'bench', '-d', 'books', '-v', 'ON_ERROR_STOP=1', '-At', '-c', query]).trim();
const percent = () => Number(sql("SELECT obj_description('autocomplete_terms_popular'::regclass, 'pg_class')"));
function stats() {
  return JSON.parse(sql(`SELECT json_agg(s) FROM (
    SELECT 'jamo' AS mode, type, count(*) AS candidates FROM autocomplete_terms_jamo GROUP BY type
    UNION ALL SELECT 'popular', type, count(*) FROM autocomplete_terms_popular GROUP BY type
  ) s`));
}
function sizes() {
  return JSON.parse(sql(`SELECT json_agg(s) FROM (SELECT relname,
    pg_relation_size(oid) AS table_bytes, pg_indexes_size(oid) AS index_bytes,
    pg_total_relation_size(oid) AS total_bytes FROM pg_class
    WHERE relname IN ('autocomplete_terms_jamo','autocomplete_terms_popular')) s`));
}
function output(name) {
  if (!/^[a-zA-Z0-9_-]+$/.test(name ?? '')) throw new Error('결과 이름은 영문·숫자·-·_만 사용하세요.');
  const dir = join(root, 'results/raw', `popular-${name}`);
  if (existsSync(dir)) throw new Error(`기존 결과 보호: 새 이름을 쓰세요 (${dir})`);
  mkdirSync(dir, { recursive: true });
  return dir;
}
function use(mode) {
  if (!['jamo', 'popular'].includes(mode)) throw new Error('모드: jamo | popular');
  if (mode === 'popular') percent(); // 준비되지 않았다면 앱 전환 전 실패
  const env = { ...process.env, AUTOCOMPLETE_MODE: mode, AUTOCOMPLETE_CLIENT: 'cancel', DIAG_ENABLED: '0' };
  docker(['up', '-d', '--wait', 'web'], { env, stdio: 'inherit' });
  const active = docker(['exec', '-T', 'web', 'printenv', 'AUTOCOMPLETE_MODE']).trim();
  if (active !== mode) throw new Error(`모드 불일치: ${active}`);
  return env;
}
if (cmd === 'prepare') {
  const keep = Number(arg);
  if (!Number.isInteger(keep) || keep < 1 || keep > 100) throw new Error('비율은 1~100 정수');
  const started = Date.now();
  docker(['exec', '-T', 'db', 'psql', '-X', '-U', 'bench', '-d', 'books', '-v', `keep_percent=${keep}`], {
    input: readFileSync(join(root, 'db/scenarios/ac_popular_up.sql'), 'utf8'), stdio: ['pipe', 'inherit', 'inherit'],
  });
  console.log(JSON.stringify({ keep_percent: keep, build_ms: Date.now() - started, candidates: stats(), sizes: sizes() }, null, 2));
} else if (cmd === 'use') {
  use(arg);
  console.log(`http://localhost:3000 — ${arg}`);
} else if (cmd === 'snapshot' || cmd === 'measure' || cmd === 'smoke') {
  const env = use(arg);
  const dir = output(label);
  const metadata = { at: new Date().toISOString(), mode: arg, kind: cmd, keep_percent: arg === 'popular' ? percent() : 100,
    candidates: stats(), sizes: sizes(), commit: run('git', ['rev-parse', 'HEAD']).trim(),
    working_tree: run('git', ['status', '--short']),
    note: '실제 검색 로그가 아닌 합성 책 인기도. 전체 검색 품질이 아닌 기존 jamo 후보 보존율.' };
  writeFileSync(join(dir, 'experiment.json'), JSON.stringify(metadata, null, 2));
  if (cmd === 'measure' || cmd === 'smoke') {
    run('node', ['bench/run.mjs', 'k6', '--target', 'autocomplete', '--label', `popular-${label}`, '--rates', '10,50', '--reps', '1', '--warmup', cmd === 'smoke' ? '5s' : '30s', '--duration', cmd === 'smoke' ? '10s' : '2m'], { env, stdio: 'inherit' });
    const expected = arg === 'jamo' ? 'autocomplete_terms_jamo' : 'autocomplete_terms_popular';
    for (const rate of [10, 50]) {
      const statements = JSON.parse(readFileSync(join(dir, 'autocomplete/warm', `rps-${rate}`, 'run-1/pg_stat_statements.json')));
      if (!statements.some(s => s.query.includes(expected) && s.calls > 0)) throw new Error(`측정 모드 확인 실패: ${rate} RPS ${expected}`);
    }
    console.log(`DB 쿼리로 측정 모드 확인: ${expected}`);
  } else {
    const traffic = JSON.parse(readFileSync(join(root, 'bench/queries.json'))).autocomplete;
    const queries = new Map();
    for (const t of traffic) {
      const chars = Array.from(t.q);
      for (let n = 1; n <= chars.length; n++) {
        const q = chars.slice(0, n).join('');
        const value = queries.get(q) ?? { q, weight: 0, groups: [] };
        value.weight++;
        if (!value.groups.includes(t.g)) value.groups.push(t.g);
        queries.set(q, value);
      }
    }
    for (const q of ['', '팡', '한가', '파이', '한강', '%', '_', '\\']) {
      if (!queries.has(q)) queries.set(q, { q, weight: 0, groups: ['manual'] });
    }
    const rows = [];
    for (const item of queries.values()) {
      const response = await fetch(`http://127.0.0.1:3000/api/autocomplete?q=${encodeURIComponent(item.q)}`, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`${item.q}: HTTP ${response.status}`);
      const body = await response.json();
      if (body.query !== item.q || !Array.isArray(body.items) || body.items.length > 10) throw new Error(`잘못된 응답: ${item.q}`);
      if (new Set(body.items.map(i => i.text)).size !== body.items.length || body.items.some(i => !['title', 'author'].includes(i.type) || typeof i.text !== 'string')) throw new Error(`중복 또는 잘못된 후보: ${item.q}`);
      rows.push({ ...item, items: body.items });
    }
    writeFileSync(join(dir, 'candidates.json'), JSON.stringify(rows, null, 2));
    console.log(`${rows.length}개 입력 저장: ${dir}`);
  }
} else if (cmd === 'compare') {
  const read = name => {
    if (!/^[a-zA-Z0-9_-]+$/.test(name ?? '')) throw new Error('결과 이름 오류');
    const dir = join(root, 'results/raw', `popular-${name}`);
    return { meta: JSON.parse(readFileSync(join(dir, 'experiment.json'))), rows: JSON.parse(readFileSync(join(dir, 'candidates.json'))) };
  };
  const base = read(arg), candidate = read(label);
  if (base.meta.mode !== 'jamo' || candidate.meta.mode !== 'popular') throw new Error('전체 jamo, popular 순서로 지정하세요.');
  const byQuery = new Map(candidate.rows.map(r => [r.q, r]));
  let original = 0, retained = 0, lostAll = 0, hadResults = 0, weightedOriginal = 0, weightedRetained = 0;
  const changes = [];
  for (const row of base.rows) {
    const other = byQuery.get(row.q);
    if (!other) throw new Error(`비교 입력 누락: ${row.q}`);
    const texts = new Set(other.items.map(i => i.text));
    const missing = row.items.filter(i => !texts.has(i.text));
    original += row.items.length; retained += row.items.length - missing.length;
    weightedOriginal += row.items.length * row.weight; weightedRetained += (row.items.length - missing.length) * row.weight;
    if (row.items.length) { hadResults++; if (!other.items.length) lostAll++; }
    if (missing.length) changes.push({ q: row.q, groups: row.groups, missing: missing.map(i => i.text), remaining: other.items.map(i => i.text) });
  }
  console.log(JSON.stringify({ keep_percent: candidate.meta.keep_percent, inputs: base.rows.length,
    candidate_retention: original ? retained / original : null,
    traffic_weighted_retention: weightedOriginal ? weightedRetained / weightedOriginal : null,
    queries_with_results_before: hadResults, queries_losing_all_results: lostAll,
    changed_queries: changes.length, changes }, null, 2));
} else {
  console.log('prepare <비율> | use <jamo|popular> | snapshot <모드> <새이름> | compare <전체이름> <축소이름> | measure <모드> <새이름> | smoke <모드> <새이름>');
  if (cmd) process.exitCode = 1;
}
