import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { classify, contextFill, recentProjects, QUERY, parseLimits, rollouts, readLimits, pack } from './host.mjs';

const now = Date.parse('2026-12-21T12:00:00Z');
const row = (o) => ({ id: o.id, title: o.id, project: 'p', status: 'completed', started: '2026-12-21T11:00:00Z',
  finished: '2026-12-21T11:50:00Z', visited: null, settled: null, waiting: null, usage: null, override: 'settled', snoozed: null, updated: '2026-12-21T11:50:00Z', ...o });

test('groups threads and hides what you already saw', () => {
  const items = classify([
    row({ id: 'waiting', status: 'running', waiting: '2026-12-21T11:40:00Z' }),
    row({ id: 'running', status: 'running', finished: null }),
    row({ id: 'failed', status: 'failed' }),
    row({ id: 'done-unseen' }),
    row({ id: 'done-seen', visited: '2026-12-21T11:55:00Z' }),
    row({ id: 'done-settled', settled: '2026-12-21T11:55:00Z' }),
    row({ id: 'done-old', finished: '2026-12-19T11:00:00Z' }),
    row({ id: 'never-ran', status: 'completed', finished: null }),
  ], now);
  assert.deepEqual(items.map((i) => [i.id, i.group]), [
    ['waiting', 'needs'], ['failed', 'needs'], ['running', 'running'], ['done-unseen', 'done'],
  ]);
});

test('needs you lists the longest wait first', () => {
  const items = classify([
    row({ id: 'new', waiting: '2026-12-21T11:59:00Z' }),
    row({ id: 'old', waiting: '2026-12-21T11:00:00Z' }),
  ], now);
  assert.deepEqual(items.map((i) => i.id), ['old', 'new']);
});

test('context fill comes from token usage, null when unknown', () => {
  const [a, b, c] = classify([
    row({ id: 'a', status: 'running', usage: '{"usedTokens":143349,"maxTokens":1000000}' }),
    row({ id: 'b', status: 'running', usage: null }),
    row({ id: 'c', status: 'running', usage: '{"usedTokens":5,"maxTokens":0}' }),
  ], now);
  assert.deepEqual([a.ctx, b.ctx, c.ctx], [0.143, null, null]);
  assert.equal(contextFill('{"usedTokens":2000,"maxTokens":1000}'), 1);
});

// A database with only the tables and columns the host reads, filled with fixtures.
function fixtureDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE projection_projects (project_id TEXT, title TEXT, deleted_at TEXT, archived_at TEXT);
    CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, project_id TEXT, title TEXT, updated_at TEXT,
      deleted_at TEXT, archived_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_runs (thread_id TEXT, ordinal INT, status TEXT, requested_at TEXT, completed_at TEXT);
    CREATE TABLE orchestration_v2_projection_runtime_requests (thread_id TEXT, status TEXT, created_at TEXT);
    CREATE TABLE orchestration_v2_projection_provider_turns (thread_id TEXT, ordinal INT, started_at TEXT, payload_json TEXT);
  `);
  const ins = (t, ...v) => db.prepare(`INSERT INTO ${t} VALUES (${v.map(() => '?').join(',')})`).run(...v);
  ins('projection_projects', 'p1', 'storefront', null, null);
  ins('projection_projects', 'p2', 'docs-site', null, null);
  ins('projection_projects', 'p3', 'billing-api', null, null);
  ins('projection_projects', 'p4', 'mobile-app', null, null);
  ins('projection_projects', 'gone', 'deleted project', '2026-12-20', null);
  const th = (id, p, upd, extra = {}) => ins('orchestration_v2_projection_threads', id, p, `title ${id}`, upd, extra.deleted ?? null, extra.archived ?? null, extra.payload ?? '{"settledOverride":"settled"}');
  th('s-old', 'p1', '2026-12-21T08:00:00Z');
  th('s-new', 'p1', '2026-12-21T11:00:00Z');
  th('s-deleted', 'p1', '2026-12-21T11:59:00Z', { deleted: '2026-12-21' });
  th('d1', 'p2', '2026-12-21T10:00:00Z');
  th('b1', 'p3', '2026-12-21T09:00:00Z');
  th('m1', 'p4', '2026-12-20T09:00:00Z');
  th('m-archived', 'p4', '2026-12-21T11:58:00Z', { archived: '2026-12-21' });
  th('x1', 'gone', '2026-12-21T11:57:00Z');
  th('d-sub', 'p2', '2026-12-21T11:56:00Z', { payload: '{"lineage":{"relationshipToParent":"subagent"}}' });
  ins('orchestration_v2_projection_runs', 's-new', 0, 'failed', '2026-12-21T09:00:00Z', '2026-12-21T09:30:00Z'); // older run, must lose
  ins('orchestration_v2_projection_runs', 's-new', 1, 'running', '2026-12-21T11:00:00Z', null);
  const turn = (o, started, usage) => ins('orchestration_v2_projection_provider_turns', 's-new', o, started, JSON.stringify(usage ? { tokenUsage: usage } : {}));
  turn(1, '2026-12-21T10:00:00Z', { usedTokens: 100, maxTokens: 1000 });
  turn(2, '2026-12-21T10:30:00Z', { usedTokens: 250, maxTokens: 1000 });
  turn(3, '2026-12-21T11:00:00Z', null); // the turn in progress has no usage yet
  ins('orchestration_v2_projection_provider_turns', 's-new', 4, '2026-12-21T09:00:00Z', '{"tokenUsage": broken'); // malformed payload
  return db;
}

test('recent projects: newest three, each with its latest live thread', () => {
  assert.deepEqual(recentProjects(fixtureDb()), [
    { project: 'storefront', id: 's-new', title: 'title s-new', updated: '2026-12-21T11:00:00Z' },
    { project: 'docs-site', id: 'd1', title: 'title d1', updated: '2026-12-21T10:00:00Z' },
    { project: 'billing-api', id: 'b1', title: 'title b1', updated: '2026-12-21T09:00:00Z' },
  ]);
});

test('the thread query reads context from the latest turn that has usage', () => {
  const rows = fixtureDb().prepare(QUERY).all();
  assert.deepEqual(classify(rows, now).map((i) => [i.id, i.group, i.ctx]), [['s-new', 'running', 0.25]]);
});

test('a malformed thread payload does not break the query', () => {
  const db = fixtureDb();
  db.prepare("UPDATE orchestration_v2_projection_threads SET payload_json = '{broken' WHERE thread_id = 's-new'").run();
  assert.deepEqual(classify(db.prepare(QUERY).all(), now).map((i) => i.id), ['s-new']);
});

test('unsettled threads stay on the board as open, at any age', () => {
  const items = classify([
    row({ id: 'open-seen', override: null, visited: '2026-12-21T11:55:00Z' }),
    row({ id: 'open-norun', override: null, status: null, started: null, finished: null, updated: '2026-12-18T12:05:00Z' }),
    row({ id: 'open-active', override: 'active', finished: '2026-12-15T10:00:00Z', updated: '2026-12-15T10:00:00Z' }),
    row({ id: 'settled-seen', visited: '2026-12-21T11:55:00Z' }),
    row({ id: 'snoozed', override: null, visited: '2026-12-21T11:55:00Z', snoozed: '2026-12-22T09:00:00Z' }),
    row({ id: 'snooze-over', override: null, finished: '2026-12-20T08:00:00Z', visited: '2026-12-20T09:00:00Z', updated: '2026-12-20T09:00:00Z', snoozed: '2026-12-21T09:00:00Z' }),
    row({ id: 'sub', override: null, lineage: 'subagent', visited: '2026-12-21T11:55:00Z' }), // subagent: never open
    row({ id: 'done', override: null }),            // unseen and fresh: done wins over open
    row({ id: 'run', override: null, status: 'running', finished: null }),
    row({ id: 'wait', override: null, waiting: '2026-12-21T11:40:00Z' }),
  ], now);
  assert.deepEqual(items.map((i) => [i.id, i.group]), [
    ['wait', 'needs'], ['run', 'running'], ['done', 'done'],
    ['open-seen', 'open'], ['snooze-over', 'open'], ['open-norun', 'open'], ['open-active', 'open'],
  ]);
  const by = Object.fromEntries(items.map((i) => [i.id, i]));
  assert.deepEqual([by['open-seen'].reason, by['open-seen'].since], ['opened', '2026-12-21T11:55:00Z']);
  assert.deepEqual([by['open-norun'].reason, by['open-norun'].since], ['updated', '2026-12-18T12:05:00Z']);
  assert.equal(by['open-active'].reason, 'finished');
});

test('the thread query finds unsettled threads that never ran', () => {
  const db = fixtureDb();
  db.prepare(`UPDATE orchestration_v2_projection_threads SET payload_json = '{"settledOverride":null}' WHERE thread_id = 'd1'`).run();
  assert.deepEqual(classify(db.prepare(QUERY).all(), now).map((i) => [i.id, i.group]), [['s-new', 'running'], ['d1', 'open']]);
});

test('when the message is too big, open threads are dropped first and needs last', () => {
  const big = 'x'.repeat(300);
  const rows = ['wait', 'run', 'done', 'open'].flatMap((kind) => Array.from({ length: 50 }, (_, i) => row({
    id: `${kind}${i}`, title: big, project: big, override: kind === 'open' ? null : 'settled', visited: kind === 'open' ? '2026-12-21T11:55:00Z' : null,
    status: kind === 'run' ? 'running' : 'completed', waiting: kind === 'wait' ? '2026-12-21T11:40:00Z' : null })));
  const items = classify(rows, now);
  const kept = JSON.parse(pack({ env: 'e', items, limits: null, recent: [] }, 100000)).items;
  const groups = [...new Set(kept.map((i) => i.group))];
  assert.ok(kept.length < items.length && !groups.includes('open') && groups[0] === 'needs');
});

test('the message stays under the size limit: long names are clipped, then items dropped', () => {
  const name = 'x'.repeat(5500);
  const rows = Array.from({ length: 200 }, (_, i) => row({ id: `t${i}`, title: name, project: name, status: 'running', finished: null }));
  const items = classify(rows, now);
  assert.ok(items.every((i) => i.project.length <= 300 && i.title.length <= 300));
  const big = JSON.parse(pack({ env: 'e', items, limits: null, recent: [] }));
  assert.equal(big.items.length, 200);
  const small = pack({ env: 'e', items, limits: null, recent: [] }, 20000);
  assert.ok(Buffer.byteLength(small) <= 20000);
  const kept = JSON.parse(small).items;
  assert.ok(kept.length > 0 && kept.length < 200);
  assert.equal(kept[0].id, items[0].id); // drops from the end, keeps what needs you first
});

const rl = (ts, primaryReset, secondaryReset) => JSON.stringify({ timestamp: ts, type: 'event_msg', payload: { type: 'token_count', info: {},
  rate_limits: { limit_id: 'codex', primary: { used_percent: 21.0, window_minutes: 300, resets_at: primaryReset },
    secondary: { used_percent: 3.0, window_minutes: 10080, resets_at: secondaryReset } } } });

test('codex limits: last rate_limits line, past resets dropped', () => {
  const sec = now / 1000;
  const text = [rl('2026-12-21T09:00:00Z', sec + 60, sec + 9999), '{"type":"other"}', rl('2026-12-21T11:00:00Z', sec - 60, sec + 3600), ''].join('\n');
  assert.deepEqual(parseLimits(text, now), {
    seenAt: '2026-12-21T11:00:00Z',
    primary: { used: 21, minutes: 300, resetsAt: null },
    secondary: { used: 3, minutes: 10080, resetsAt: now + 3600000 },
  });
  const good = rl('2026-12-21T11:30:00Z', sec + 60, sec + 60);
  assert.equal(parseLimits([good, '{"timestamp":"2026-12-21T11:40:00Z","payload":{"rate_limits":null}}'].join('\n'), now)?.seenAt, '2026-12-21T11:30:00Z');
  assert.equal(parseLimits([good, good.slice(0, 120)].join('\n'), now)?.seenAt, '2026-12-21T11:30:00Z');
  assert.equal(parseLimits('{"type":"other"}\n', now), null);
  // only payload.rate_limits on a token_count event counts; the same key nested deeper is a decoy
  const decoy = JSON.stringify({ timestamp: '2026-12-21T11:50:00Z', type: 'response_item', payload: { type: 'function_call_output',
    output: { rate_limits: { primary: { used_percent: 99, window_minutes: 300, resets_at: sec + 60 } } } } });
  const nested = JSON.stringify({ timestamp: '2026-12-21T11:55:00Z', type: 'event_msg', payload: { type: 'token_count', info: {},
    rate_limits: { primary: { used_percent: 21, window_minutes: 300, resets_at: sec + 60 } }, extra: { rate_limits: { primary: { used_percent: 99 } } } } });
  assert.equal(parseLimits([good, decoy].join('\n'), now)?.seenAt, '2026-12-21T11:30:00Z');
  assert.equal(parseLimits([good, nested].join('\n'), now)?.primary.used, 21);
  assert.equal(parseLimits('{"rate_limits": broken\n', now), null);
});

test('codex limits: newest rollout wins, no codex folder means null', () => {
  assert.deepEqual(rollouts('/nonexistent/codex/sessions'), []);
  assert.equal(readLimits(rollouts('/nonexistent/codex/sessions'), now), null);

  const dir = mkdtempSync(`${tmpdir()}/codex-`);
  try {
    const day = (d) => { mkdirSync(`${dir}/2026/12/${d}`, { recursive: true }); return `${dir}/2026/12/${d}`; };
    const sec = now / 1000;
    writeFileSync(`${day('19')}/rollout-a.jsonl`, rl('2026-12-19T10:00:00Z', sec + 60, sec + 60));
    writeFileSync(`${day('20')}/rollout-b.jsonl`, rl('2026-12-20T10:00:00Z', sec + 60, sec + 60));
    writeFileSync(`${day('21')}/rollout-c.jsonl`, rl('2026-12-21T10:00:00Z', sec + 60, sec + 60));
    writeFileSync(`${day('21')}/rollout-d.jsonl`, '{"type":"session_meta"}\n'); // new session, no limits yet
    writeFileSync(`${day('21')}/notes.txt`, 'ignored');
    const at = (f, t) => utimesSync(`${dir}/2026/12/${f}`, new Date(t), new Date(t));
    at('21/rollout-c.jsonl', 1000000); at('21/rollout-d.jsonl', 2000000); at('20/rollout-b.jsonl', 3000000); // b is newest, but its day is older
    const files = rollouts(dir);
    assert.deepEqual(files.map((f) => f.path.slice(dir.length)), ['/2026/12/20/rollout-b.jsonl', '/2026/12/21/rollout-d.jsonl', '/2026/12/21/rollout-c.jsonl']);
    assert.equal(readLimits(files, now).seenAt, '2026-12-20T10:00:00Z'); // the 19th is outside the two newest days
    assert.equal(readLimits(files.slice(1), now).seenAt, '2026-12-21T10:00:00Z'); // d has no limits yet, so c answers
  } finally { rmSync(dir, { recursive: true }); }
});

test('codex limits: the newest reading wins, even if another file was written later', () => {
  const dir = mkdtempSync(`${tmpdir()}/codex-`);
  try {
    mkdirSync(`${dir}/2026/12/21`, { recursive: true });
    const sec = now / 1000, f = (n) => `${dir}/2026/12/21/rollout-${n}.jsonl`;
    writeFileSync(f('a'), rl('2026-12-21T12:00:00Z', sec + 60, sec + 60));                              // session A: noon reading
    writeFileSync(f('b'), rl('2026-12-21T09:00:00Z', sec + 60, sec + 60) + '\n{"type":"other output"}\n'); // session B: 9am reading, written to later
    utimesSync(f('a'), new Date(now), new Date(now));
    utimesSync(f('b'), new Date(now + 60000), new Date(now + 60000));
    assert.equal(readLimits(rollouts(dir), now).seenAt, '2026-12-21T12:00:00Z');
    // an unreadable file throws, so the host retries it next tick instead of remembering the gap
    assert.throws(() => readLimits([{ path: f('gone'), mtime: now }], now));
  } finally { rmSync(dir, { recursive: true }); }
});
