// Native messaging host: Chrome starts this, it reads T3 Code's local database
// (read-only) and sends a status snapshot whenever the data changes.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, statSync, openSync, readSync, fstatSync, closeSync } from 'node:fs';
import { homedir } from 'node:os';

const DIR = `${homedir()}/.t3/userdata`;
const DB_PATH = `${DIR}/statev2.sqlite`;
const DONE_WINDOW_MS = 24 * 60 * 60 * 1000; // unseen finished work older than a day drops off
const CODEX_DIR = `${homedir()}/.codex/sessions`;
const TAIL_BYTES = 256 * 1024; // rate_limits rides on every token_count event, so a recent one is near the end

// Every json_extract is guarded by json_valid: one malformed payload would otherwise fail the whole query.
// shortcut: reads T3's internal tables, not a public API. A T3 update can rename them; fix the query when it does.
export const QUERY = `
WITH latest AS (
  SELECT thread_id, status, requested_at, completed_at,
         ROW_NUMBER() OVER (PARTITION BY thread_id ORDER BY ordinal DESC) AS rn
  FROM orchestration_v2_projection_runs
)
SELECT t.thread_id AS id, t.title, p.title AS project, t.updated_at AS updated,
       l.status, l.requested_at AS started, l.completed_at AS finished,
       CASE WHEN json_valid(t.payload_json) THEN json_extract(t.payload_json, '$.lastVisitedAt') END AS visited,
       CASE WHEN json_valid(t.payload_json) THEN json_extract(t.payload_json, '$.settledAt') END AS settled,
       CASE WHEN json_valid(t.payload_json) THEN json_extract(t.payload_json, '$.settledOverride') END AS override,
       CASE WHEN json_valid(t.payload_json) THEN json_extract(t.payload_json, '$.snoozedUntil') END AS snoozed,
       CASE WHEN json_valid(t.payload_json) THEN json_extract(t.payload_json, '$.lineage.relationshipToParent') END AS lineage,
       (SELECT min(r.created_at) FROM orchestration_v2_projection_runtime_requests r
         WHERE r.thread_id = t.thread_id AND r.status = 'pending') AS waiting,
       (SELECT json_extract(pt.payload_json, '$.tokenUsage') FROM orchestration_v2_projection_provider_turns pt
         WHERE pt.thread_id = t.thread_id AND json_valid(pt.payload_json) AND json_extract(pt.payload_json, '$.tokenUsage') IS NOT NULL
         ORDER BY pt.started_at DESC, pt.ordinal DESC LIMIT 1) AS usage
FROM orchestration_v2_projection_threads t
LEFT JOIN latest l ON l.thread_id = t.thread_id AND l.rn = 1 -- a thread that never ran can still be open
LEFT JOIN projection_projects p ON p.project_id = t.project_id
WHERE t.deleted_at IS NULL AND t.archived_at IS NULL`;

// The 3 projects worked on most recently, each with its latest thread, for "Pick up again". Subagent threads are skipped.
const RECENT = `
SELECT project, id, title, updated FROM (
  SELECT p.title AS project, t.thread_id AS id, t.title, t.updated_at AS updated,
         ROW_NUMBER() OVER (PARTITION BY t.project_id ORDER BY t.updated_at DESC) AS rn
  FROM orchestration_v2_projection_threads t
  JOIN projection_projects p ON p.project_id = t.project_id
  WHERE t.deleted_at IS NULL AND t.archived_at IS NULL AND p.deleted_at IS NULL AND p.archived_at IS NULL
    AND coalesce(CASE WHEN json_valid(t.payload_json) THEN json_extract(t.payload_json, '$.lineage.relationshipToParent') END, '') <> 'subagent')
WHERE rn = 1 ORDER BY updated DESC LIMIT 3`;

const clip = (s) => (s || '').slice(0, 300); // keeps the message small whatever the names are
const MAX_BYTES = 900 * 1024; // Chrome refuses host messages over 1 MB

// The message as JSON, under the size limit. Items are dropped from the end if it's still too big: they come sorted
// needs, running, done, open, so open threads go first and what needs you goes last.
export function pack(msg, max = MAX_BYTES) {
  let items = msg.items.slice(0, 200), json;
  while (Buffer.byteLength(json = JSON.stringify({ ...msg, items })) > max && items.length) items = items.slice(0, Math.floor(items.length * 0.9));
  return json;
}

// tokenUsage JSON → share of the context window used, 0..1, or null
export function contextFill(json) {
  try {
    const { usedTokens: u, maxTokens: m } = JSON.parse(json);
    return u >= 0 && m > 0 ? Math.round(Math.min(1, u / m) * 1000) / 1000 : null;
  } catch { return null; }
}

// Rows → [{ id, title, project, group: 'needs'|'running'|'done'|'open', reason, since, ctx }], or nothing for idle threads.
// open: T3 hasn't settled the thread (settledOverride isn't 'settled'), and none of the other groups apply.
export function classify(rows, now = Date.now()) {
  const items = [];
  for (const r of rows) {
    const base = { id: r.id, title: clip(r.title) || 'Untitled', project: clip(r.project) || null, ctx: contextFill(r.usage) };
    const seen = (r.visited || '') >= (r.finished || '') || (r.settled || '') >= (r.finished || '');
    const fresh = r.finished && !seen && now - Date.parse(r.finished) <= DONE_WINDOW_MS; // finished, unseen, within a day
    if (r.waiting) items.push({ ...base, group: 'needs', reason: 'waiting', since: r.waiting });
    else if (r.status === 'running') items.push({ ...base, group: 'running', since: r.started });
    else if (fresh && r.status === 'failed') items.push({ ...base, group: 'needs', reason: 'failed', since: r.finished });
    else if (fresh) items.push({ ...base, group: 'done', since: r.finished }); // even if settled: T3 may settle on its own
    else if (r.snoozed && Date.parse(r.snoozed) > now) continue;
    else if (r.override !== 'settled' && r.lineage !== 'subagent') { // subagents belong to their parent thread
      // since: whichever happened last, and the page says which ("opened 2 h ago", "finished 3 d ago")
      const [since, reason] = [[r.finished, 'finished'], [r.visited, 'opened'], [r.updated, 'updated']]
        .filter(([t]) => t).sort((a, b) => b[0].localeCompare(a[0]))[0] || [null, 'updated'];
      items.push({ ...base, group: 'open', reason, since });
    }
  }
  const order = { needs: 0, running: 1, done: 2, open: 3 };
  // needs you: oldest first, it has waited longest. The rest: newest first.
  return items.sort((a, b) => order[a.group] - order[b.group] ||
    (a.group === 'needs' ? (a.since || '').localeCompare(b.since || '') : (b.since || '').localeCompare(a.since || '')));
}

export function recentProjects(db) {
  return db.prepare(RECENT).all().map((r) => ({ project: clip(r.project), id: r.id, title: clip(r.title) || 'Untitled', updated: r.updated }));
}

// Codex rollout files in the two newest day folders, newest write first. No Codex: [].
// shortcut: a session that started 2+ days ago and is still writing is missed; walk more folders if that matters.
export function rollouts(dir = CODEX_DIR) {
  const sub = (p) => { try { return readdirSync(p).filter((n) => /^\d+$/.test(n)).sort().reverse(); } catch { return []; } };
  const days = [];
  for (const y of sub(dir)) for (const m of sub(`${dir}/${y}`)) for (const d of sub(`${dir}/${y}/${m}`)) {
    if (days.length < 2) days.push(`${dir}/${y}/${m}/${d}`);
  }
  const files = [];
  for (const d of days) {
    for (const f of readdirSync(d)) {
      if (f.startsWith('rollout-') && f.endsWith('.jsonl')) files.push({ path: `${d}/${f}`, mtime: statSync(`${d}/${f}`).mtimeMs });
    }
  }
  return files.sort((a, b) => b.mtime - a.mtime);
}

// Latest usable rate_limits line of a rollout → { seenAt, primary, secondary }, each window { used, minutes, resetsAt (ms) }.
// Reads payload.rate_limits of token_count events only, walking back past half-written lines and null limits.
export function parseLimits(text, now = Date.now()) {
  const win = (w) => w && typeof w.used_percent === 'number' ? {
    used: w.used_percent, minutes: w.window_minutes ?? null,
    resetsAt: w.resets_at * 1000 > now ? w.resets_at * 1000 : null, // a reset that already happened is not shown
  } : null;
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"rate_limits"')) continue;
    let j;
    try { j = JSON.parse(lines[i]); } catch { continue; }
    if (j?.payload?.type !== 'token_count') continue; // the same key can appear nested in tool output; only this one is Codex's
    const rl = j.payload.rate_limits, primary = win(rl?.primary), secondary = win(rl?.secondary);
    if (primary || secondary) return { seenAt: j.timestamp || null, primary, secondary };
  }
  return null;
}

function tail(path) {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size, len = Math.min(size, TAIL_BYTES), buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, size - len);
    return buf.toString('utf8');
  } finally { closeSync(fd); }
}

// The newest reading across sessions, by the reading's own timestamp. Files come newest write first, and a file
// last written before the best reading so far can't hold a newer one, so the walk stops there.
// Throws if a file can't be read, so the caller retries instead of caching a gap.
export function readLimits(files, now = Date.now()) {
  let best = null, bestAt = -Infinity;
  for (const f of files) {
    if (f.mtime < bestAt) break;
    const l = parseLimits(tail(f.path), now), at = Date.parse(l?.seenAt) || 0;
    if (l && (!best || at > bestAt)) { best = l; bestAt = at; }
  }
  return best;
}

function send(msg) {
  const body = Buffer.from(JSON.stringify(msg));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(body.length); // Chrome's framing: 4-byte length, native byte order (little-endian on Macs)
  process.stdout.write(Buffer.concat([len, body]));
}

function main() {
  let db = null, version = null, last = '', codexKey, limits = null;
  const env = () => { try { return readFileSync(`${DIR}/environment-id`, 'utf8').trim(); } catch { return null; } };

  const tick = () => {
    try {
      db ??= new DatabaseSync(DB_PATH, { readOnly: true });
      // data_version changes only when another connection (T3) commits, so this check is nearly free
      const v = db.prepare('PRAGMA data_version').get().data_version;
      // data_version doesn't see Codex's files, so their newest mtime is checked in the same tick
      let files = [];
      try { files = rollouts(); } catch {}
      const key = files[0] ? `${files[0].path}:${files[0].mtime}` : '';
      if (v === version && key === codexKey) return;
      // the key is only remembered after a read that worked, so an unreadable file is retried next tick
      if (key !== codexKey) { try { limits = readLimits(files); codexKey = key; } catch {} }
      version = v;
      const msg = pack({ env: env(), items: classify(db.prepare(QUERY).all()), limits, recent: recentProjects(db) });
      if (msg !== last) { last = msg; send(JSON.parse(msg)); }
    } catch (e) {
      // T3 not installed or not started yet, or its schema changed: report and keep retrying
      try { db?.close(); } catch {}
      db = null; version = null;
      const msg = JSON.stringify({ error: String(e.message || e) });
      if (msg !== last) { last = msg; send(JSON.parse(msg)); }
    }
  };

  tick();
  setInterval(tick, 1000);
  process.stdin.on('end', () => process.exit(0)); // Chrome closed the connection
  process.stdin.resume();
}

if (import.meta.main) main();
