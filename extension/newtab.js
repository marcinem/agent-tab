// The board: one note per thread. The first paint is still; motion happens only when the data changes,
// on hover and press, and in the slow CSS loops. Changes animate with the Web Animations API (FLIP).
const $ = (id) => document.getElementById(id);
const notesEl = $('notes');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';     // entering and leaving
const EASE_IN_OUT = 'cubic-bezier(0.77, 0, 0.175, 1)'; // moving across the board
const MOVE_MS = 240, LEAVE_MS = 200, HANDOFF_MS = 100; // at 100ms a leaving note is about 90% gone
const STAGGER = [0, 30, 50, 65, 75];
const FOCUSABLE = 'a[href], button'; // shrinking gaps, capped, so several new notes read as one wave
let state = null, pileOpen = false, painted = false;
const nodes = new Map(); // key → li, so a thread keeps its note (and its focus) across renders

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text; // thread titles are user text: never innerHTML
  return e;
}
function ago(t) {
  const m = Math.max(0, Math.round((Date.now() - (typeof t === 'number' ? t : Date.parse(t))) / 60000));
  return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`;
}
function when(item) {
  const a = ago(item.since);
  if (item.reason === 'failed') return a === 'now' ? 'failed now' : `failed ${a} ago`;
  if (item.group === 'needs') return `waiting ${a}`;
  if (item.group === 'running') return `running for ${a}`;
  if (item.group === 'open') return a === 'now' ? `${item.reason} now` : `${item.reason} ${a} ago`; // opened, finished or updated
  return a === 'now' ? 'finished now' : `finished ${a} ago`;
}
function cells(n, on) {
  const c = el('span', 'cells');
  c.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < n; i++) c.append(el('i', i < on ? 'on' : ''));
  return c;
}
const pl = (n, one, many) => (n === 1 ? one : many);
const hhmm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const href = (id) => `t3code://threads/${encodeURIComponent(state.env)}/${encodeURIComponent(id)}`;
const li = (key, note) => [key, note];

// ---- notes ----
function threadNote(item) {
  const kind = item.reason === 'failed' ? 'failed needs' : item.group;
  const n = el(state.env ? 'a' : 'div', `note ${kind}`);
  if (state.env) n.href = href(item.id);
  const head = el('div');
  if (item.project) head.append(el('div', 'project', item.project));
  head.append(el('div', 'title', item.title));
  const foot = el('div', 'foot');
  if (item.ctx != null && item.group !== 'done') {
    const p = Math.round(item.ctx * 100), ctx = el('div', 'ctx');
    ctx.title = `Context window ${p}% used`;
    ctx.append(cells(8, Math.max(1, Math.round(p / 12.5))), el('span', 'mono', `${p}%`), el('span', 'sr', ' context used'));
    foot.append(ctx);
  }
  foot.append(el('div', 'state mono', when(item)));
  n.append(head, foot);
  return n;
}

function pileNote(done) {
  const b = el('button', 'note done pile');
  b.type = 'button';
  const head = el('div');
  head.append(el('div', 'count', `${done.length} finished, not opened yet`));
  done.slice(0, 3).forEach((d) => head.append(el('div', 'peek', d.title)));
  const foot = el('div', 'foot');
  foot.append(el('div', 'state link', 'Spread them out'));
  b.append(el('span', 'under'), el('span', 'under'), head, foot);
  b.onclick = () => { pileOpen = true; render(); notesEl.querySelector('.note.done')?.focus(); };
  return b;
}

function blankNote() {
  const a = el('a', 'note blank');
  a.href = 't3code://new';
  const head = el('div');
  head.append(el('div', 'title', 'Start a new thread'), el('div', 'project', 'Nothing is running and nothing is waiting on you.'));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 28 28');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M14 2v24M2 14h24');
  svg.append(path);
  a.append(head, svg);
  return a;
}

function recentNote(r) {
  const n = el(state.env ? 'a' : 'div', 'note faded');
  if (state.env) n.href = href(r.id);
  const h = el('div');
  h.append(el('div', 'project', 'Pick up again'), el('div', 'title', r.project));
  const f = el('div', 'foot');
  f.append(el('div', 'project', r.title), el('div', 'state mono', `last thread ${ago(r.updated)} ago`));
  n.append(h, f);
  return n;
}

function errorNote(error) {
  const n = el('div', 'note grey wide'), cmd = el('div', 'cmd'), copy = el('button', null, 'Copy');
  copy.type = 'button';
  copy.onclick = () => { navigator.clipboard?.writeText('npm run install-host'); copy.textContent = 'Copied'; };
  cmd.append(el('code', null, 'npm run install-host'), copy);
  n.append(
    el('p', null, 'Your threads are fine. The helper that reads T3 Code’s local data isn’t answering. Run this in the Agent tab folder, then reload this tab.'),
    cmd,
    el('div', 'project', 'If the helper is already installed, open T3 Code once so its data exists.'),
    el('div', 'detail mono', error));
  return n;
}

// What the board should hold, in reading and focus order: needs, running, done or the pile, open, then the rest.
function plan(mode, needs, running, done, open) {
  if (mode === 'connecting') return [];
  if (mode === 'error') return [li('error', errorNote(state.error))];
  const out = [];
  if (mode === 'empty') out.push(li('new', blankNote()));
  for (const i of [...needs, ...running]) out.push(li(`t:${i.id}`, threadNote(i)));
  if (done.length > 3 && !pileOpen) out.push(li('pile', pileNote(done)));
  else for (const i of done) out.push(li(`t:${i.id}`, threadNote(i)));
  for (const i of open) out.push(li(`t:${i.id}`, threadNote(i)));
  if (mode === 'empty') {
    // same key as the thread, so a project you pick up turns into its running note instead of swapping
    const shown = new Set([...done, ...open].map((i) => i.id));
    for (const r of state.recent || []) if (!shown.has(r.id)) out.push(li(`t:${r.id}`, recentNote(r)));
  }
  return out;
}

// ---- motion ----
// Centre and tilt as seen; size both as laid out (lw, lh) and as seen (w = lw × the current scale, mid-flight included).
function measure(n) {
  const r = n.getBoundingClientRect(), cs = getComputedStyle(n), sc = parseFloat(cs.scale) || 1;
  const work = n.classList.contains('running') ? getComputedStyle(n, '::before').transform : null;
  return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, lw: n.offsetWidth, lh: n.offsetHeight, sc, w: n.offsetWidth * sc, rot: cs.rotate, bg: cs.backgroundColor, work };
}
// Our own animations only; the CSS loops and hover transitions keep running.
const stopOwn = (n) => n.getAnimations({ subtree: true }).forEach((a) => {
  if (!(a instanceof CSSAnimation) && !(a instanceof CSSTransition)) a.cancel();
});
const deg = (r) => parseFloat(r) || 0;

// A note that stayed: travel from where it was, at its old size and tilt, and fade its old colour away.
function move(n, a) {
  const b = measure(n);
  const dx = a.cx - b.cx, dy = a.cy - b.cy;
  if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || Math.abs(a.w / b.w - 1) > 0.01 || a.rot !== b.rot) {
    // one keyframe at offset 0: the end is whatever CSS says, hover included, so nothing jumps when it finishes
    n.animate([{ translate: `${dx}px ${dy}px`, scale: String(a.w / b.lw), rotate: a.rot, offset: 0 }], { duration: MOVE_MS, easing: EASE_IN_OUT });
  }
  if (a.bg !== b.bg) {
    const was = el('span', 'was');
    was.style.backgroundColor = a.bg;
    n.prepend(was);
    was.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MOVE_MS, easing: 'ease', fill: 'forwards' }).onfinish = () => was.remove();
  }
  // it stopped working: the line runs to the full width from wherever it was, then fades
  if (a.work && !n.classList.contains('running')) {
    const end = el('span', 'work-end');
    n.append(end);
    end.animate([{ transform: a.work === 'none' ? 'scaleX(0)' : a.work, opacity: 0.5, easing: EASE_OUT }, { transform: 'none', opacity: 0.5, offset: 0.55, easing: 'ease' }, { transform: 'none', opacity: 0 }],
      { duration: 280, fill: 'forwards' }).onfinish = () => end.remove();
  }
}

// A new note lands: a slight drop, settling scale and tilt, the lifted shadow tightening into place.
function land(n, delay) {
  const r = deg(getComputedStyle(n).rotate);
  const o = { duration: MOVE_MS, delay, easing: EASE_OUT, fill: 'backwards' };
  n.animate([{ translate: '0 -14px', scale: '1.06', rotate: `${r + (r < 0 ? -3 : 3)}deg`, offset: 0 }], o);
  n.animate([{ opacity: 0, offset: 0 }, { opacity: 1, offset: 0.4 }], { ...o, easing: 'linear' });
  n.animate([{ opacity: 1, offset: 0 }], { ...o, pseudoElement: '::after' });
}

// Finished notes come out of the pile they were stacked in.
function fan(n, pile, delay) {
  const b = measure(n);
  n.animate([{ translate: `${pile.cx - b.cx}px ${pile.cy - b.cy}px`, rotate: pile.rot, scale: '0.96', offset: 0 }],
    { duration: 260, delay, easing: EASE_OUT, fill: 'backwards' });
}

// A note that left (opened, archived, finished and seen) lifts off the board and fades where it was.
function leave(n, a) {
  const board = $('board').getBoundingClientRect();
  n.classList.add('ghost');
  Object.assign(n.style, { left: `${a.cx - board.left - a.lw / 2}px`, top: `${a.cy - board.top - a.lh / 2}px`, width: `${a.lw}px`, height: `${a.lh}px`, rotate: a.rot });
  n.removeAttribute('href');
  n.tabIndex = -1;
  $('board').append(n);
  const o = { duration: LEAVE_MS, easing: EASE_OUT, fill: 'forwards' };
  n.animate([{ translate: '0 0', scale: String(a.sc), opacity: 1 }, { translate: '0 -16px', scale: String(a.sc * 1.04), opacity: 0 }], o).onfinish = () => n.remove();
  n.animate([{ opacity: 0 }, { opacity: 1 }], { ...o, pseudoElement: '::after' });
}

// The count in the headline rolls: the old number leaves the way the count moved, the new one arrives.
function headline(mode, needs, running, done, open, animate) {
  // quiet, but threads are still on the board: say what's there
  const threads = (n) => `${n} ${pl(n, 'thread', 'threads')}`;
  const quiet = done && open ? `Nothing needs you. ${done} finished, ${open} still open.`
    : done ? `Nothing needs you. ${threads(done)} finished.` : open ? `Nothing needs you. ${threads(open)} still open.` : 'All quiet here';
  const [num, rest] = mode === 'needs' ? [needs, ` ${pl(needs, 'thread needs', 'threads need')} you`]
    : mode === 'running' ? [running, ` ${pl(running, 'agent is', 'agents are')} at work`]
    : [null, mode === 'error' ? 'Can’t see T3 Code right now' : mode === 'empty' ? quiet : ''];
  const h = $('headline'), was = h.dataset.num ? Number(h.dataset.num) : null;
  if (was === num && h.dataset.rest === rest) return;
  const oldText = h.textContent;
  h.dataset.num = num ?? '';
  h.dataset.rest = rest;
  if (num == null) { h.replaceChildren(rest); }
  else {
    const roll = el('span', 'roll'), now = el('span', null, String(num));
    roll.append(now);
    h.replaceChildren(roll, rest);
    if (animate && was != null && was !== num) {
      const old = el('span', null, String(was)), up = num > was ? -1 : 1;
      old.setAttribute('aria-hidden', 'true');
      roll.prepend(old);
      const o = { duration: 220, easing: EASE_OUT, fill: 'forwards' };
      old.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: `translateY(${up * 70}%)`, opacity: 0 }], o).onfinish = () => old.remove();
      now.animate([{ transform: `translateY(${-up * 70}%)`, opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], o);
      return;
    }
  }
  if (animate && oldText) h.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease' });
}

// ---- strip: date, and Codex limits when Codex is there ----
function strip(mode) {
  const box = $('strip');
  box.hidden = mode === 'error' || mode === 'connecting';
  if (box.hidden) return;
  const now = Date.now(), lim = state.limits;
  const head = el('div', 'strip-head');
  head.append(el('span', null, 'Agent tab'),
    el('span', null, `${new Date(now).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${hhmm(now)}`));
  const rows = [head];
  const name = (m) => (m === 10080 ? 'Codex, week' : m && m % 1440 === 0 ? `Codex, ${m / 1440} days` : m ? `Codex, ${Math.round(m / 60)} hours` : 'Codex');
  const resets = (w) => !w.resetsAt || w.resetsAt <= now ? '' // a reset that already passed says nothing useful
    : `resets ${w.resetsAt - now < 864e5 ? hhmm(w.resetsAt) : new Date(w.resetsAt).toLocaleDateString('en-GB', { weekday: 'short' })}`;
  const wins = lim ? [lim.primary, lim.secondary].filter(Boolean) : [];
  wins.forEach((w, i) => {
    const v = Math.round(w.used), r = el('div', 'limit');
    r.append(el('span', null, name(w.minutes)), cells(16, Math.max(1, Math.round(v / 6.25))), el('span', 'mono', `${v}%`));
    const small = el('div', 'small');
    small.append(el('span', null, i === wins.length - 1 && lim.seenAt ? `Last seen ${ago(lim.seenAt)} ago` : ''), el('span', 'mono', resets(w)));
    rows.push(r, small);
  });
  box.replaceChildren(...rows);
}

function favicon(mode) {
  const token = mode === 'needs' ? '--orange' : mode === 'running' ? '--sky' : mode === 'error' ? '--muted' : '--lilac';
  const fill = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  $('favicon').href = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="1.5" fill="${fill}" transform="rotate(-6 8 8)"/></svg>`);
}

// ---- render: measure, update in place, then play the difference ----
function render() {
  if (!state) return;
  const animate = painted && !document.hidden && !reduce.matches;
  const items = state.items || [];
  const by = (g) => items.filter((i) => i.group === g);
  const needs = by('needs'), running = by('running'), done = by('done'), open = by('open');
  const mode = state.error ? 'error' : state.connecting ? 'connecting' : needs.length ? 'needs' : running.length ? 'running' : 'empty';

  const first = new Map(); // where every note is now, as the user sees it, mid-flight included
  if (animate) for (const [k, item] of nodes) first.set(k, measure(item.firstChild));

  // remember focus by note and by position inside it, since a refresh can rebuild the focused control
  const focused = document.activeElement, next = new Map();
  let focusKey = null, focusAt = -1, focusPos = -1, pos = 0;
  for (const [k, item] of nodes) {
    if (item.contains(focused)) { focusKey = k; focusAt = [...item.querySelectorAll(FOCUSABLE)].indexOf(focused); focusPos = pos; }
    pos++;
  }
  plan(mode, needs, running, done, open).forEach(([key, fresh], i) => {
    let item = nodes.get(key);
    if (item && item.firstChild.tagName === fresh.tagName) {
      const n = item.firstChild;
      stopOwn(n);
      n.className = fresh.className;
      if (fresh.href) n.href = fresh.href;
      n.onclick = fresh.onclick;
      n.replaceChildren(...fresh.childNodes);
    } else {
      item = el('li');
      item.append(fresh);
    }
    next.set(key, item);
    if (notesEl.children[i] !== item) notesEl.insertBefore(item, notesEl.children[i] || null);
  });
  const pileGone = first.get('pile') && !next.has('pile') ? first.get('pile') : null;
  let leaving = 0;
  for (const [k, item] of nodes) {
    if (next.get(k) === item) continue;
    const n = item.firstChild;
    item.remove();
    if (animate && k !== 'pile') { leave(n, first.get(k)); leaving++; } // the pile doesn't leave, it opens into notes
  }
  nodes.clear();
  for (const [k, v] of next) nodes.set(k, v);
  // a focused note that left hands focus to the note now in its place (or the one before), else the heading
  const order = [...next.values()];
  const target = focused?.isConnected && !focused.closest('.ghost') ? focused
    : next.has(focusKey) ? next.get(focusKey).querySelectorAll(FOCUSABLE)[focusAt]
    : focusKey != null ? order[Math.min(focusPos, order.length - 1)]?.querySelector(FOCUSABLE) || $('headline') : null;
  if (target && target !== document.activeElement) target.focus({ preventScroll: true });

  document.body.dataset.state = mode;
  document.title = needs.length ? `(${needs.length}) New tab` : 'New tab';
  headline(mode, needs.length, running.length, done.length, open.length, animate);
  strip(mode);
  favicon(mode);
  // the shapes' tempo follows activity: slowest when quiet, gentle while something waits on you.
  // playbackRate changes speed without a jump
  for (const a of document.querySelector('.stage').getAnimations({ subtree: true })) {
    if (a.animationName === 'drift') a.updatePlaybackRate(mode === 'empty' ? 0.5 : mode === 'needs' ? 0.64 : 1);
  }

  if (animate) {
    // new notes often land where old ones are lifting off, so they wait until those are nearly gone
    const after = leaving ? HANDOFF_MS : 0;
    let k = 0;
    for (const [key, item] of next) {
      const n = item.firstChild, a = first.get(key), d = STAGGER[Math.min(k, STAGGER.length - 1)];
      if (a) move(n, a);
      else if (pileGone && n.classList.contains('done')) { fan(n, pileGone, d); k++; }
      else { land(n, after + d); k++; }
    }
  }
  if (!painted && mode !== 'connecting') {
    // the first real board appears already settled: no transitions, no landings
    document.body.offsetWidth;
    document.documentElement.classList.remove('instant');
    painted = true;
  }
}

// our change animations are short, so when the tab hides or motion is turned off they jump to their end
const finishOwn = () => document.getAnimations().forEach((a) => {
  if (!(a instanceof CSSAnimation) && !(a instanceof CSSTransition)) a.finish();
});
const visibility = () => {
  document.documentElement.classList.toggle('paused', document.hidden);
  if (document.hidden) finishOwn();
};
visibility(); // a tab opened in the background starts paused
document.addEventListener('visibilitychange', visibility);
reduce.addEventListener('change', () => { if (reduce.matches) finishOwn(); });
// ---- the shapes flee the pointer: pushed away near it, drifting home when it goes ----
// Each shape's .flee layer gets an offset that eases toward a target (exponential, so it never overshoots).
// The loop runs only while the pointer moves near a shape or a shape is still settling.
const fine = matchMedia('(hover: hover) and (pointer: fine)');
const fleers = [...document.querySelectorAll('.flee')].map((layer) => ({ layer, shape: layer.firstElementChild, x: 0, y: 0 }));
const FLEE_TAU = 70, HOME_TAU = 200; // ms: away settles in about 210ms, home in about 600ms (95%)
let pointer = null, frame = 0, lastT = 0, lastMove = 0, measuredAt = -1e9, keep = [];
const fleeOn = () => fine.matches && !reduce.matches && !document.hidden && !document.documentElement.classList.contains('instant');
function fleeHome() { // instantly, for a hidden tab or reduced motion
  cancelAnimationFrame(frame); frame = 0; pointer = null;
  for (const f of fleers) { f.x = f.y = 0; f.v = f.layer.style.translate = ''; }
}
// where each shape would be without the push. Reading layout costs a style pass, and the drift is slow,
// so this is read a few times a second, not every frame
function measureHomes(t) {
  if (t - measuredAt < 250) return;
  measuredAt = t;
  keep = [$('headline'), $('strip')].filter((e) => !e.hidden).map((e) => e.getBoundingClientRect()).map((r) => ({ l: r.left - 16, t: r.top - 16, r: r.right + 16, b: r.bottom + 16 }));
  for (const f of fleers) {
    const r = f.shape.getBoundingClientRect();
    f.home = r.width ? { l: r.left - f.x, t: r.top - f.y, r: r.right - f.x, b: r.bottom - f.y } : null; // null: hidden at this width
    if (f.home) f.reach = Math.max(r.width, r.height) * 0.6 + 80; // 1.2 × the radius, plus some air
  }
}
function fleeStep(t) {
  const dt = Math.min(64, t - (lastT || t)); lastT = t;
  const vw = innerWidth, vh = innerHeight;
  measureHomes(t);
  let busy = false, near = false;
  fleers.forEach((f) => {
    const home = f.home;
    if (!home) return; // hidden at this width
    const cx = (home.l + home.r) / 2, cy = (home.t + home.b) / 2, rad = Math.max(home.r - home.l, home.b - home.t) / 2;
    let tx = 0, ty = 0;
    if (pointer) {
      const dx = cx - pointer.x, dy = cy - pointer.y, d = Math.hypot(dx, dy), reach = f.reach;
      if (d < reach) {
        near = true;
        const s = 1 - d / reach, push = Math.min(88, 24 + rad * 0.4) * s * s * (3 - 2 * s); // smoothstep: soft at the edge
        tx = d ? (dx / d) * push : 0; ty = d ? (dy / d) * push : -push;
        // never further off screen than at home
        tx = Math.min(Math.max(tx, Math.min(0, -home.l)), Math.max(0, vw - home.r));
        ty = Math.min(Math.max(ty, Math.min(0, -home.t)), Math.max(0, vh - home.b));
        // never over the headline or the strip: back off until clear
        const hits = (k) => keep.some((z) => home.l + tx * k < z.r && home.r + tx * k > z.l && home.t + ty * k < z.b && home.b + ty * k > z.t);
        const k = [1, 0.75, 0.5, 0.25, 0].find((k) => !hits(k)) ?? 0;
        tx *= k; ty *= k;
      }
    }
    const away = tx * tx + ty * ty > f.x * f.x + f.y * f.y;
    const a = 1 - Math.exp(-dt / (away ? FLEE_TAU : HOME_TAU));
    f.x += (tx - f.x) * a; f.y += (ty - f.y) * a;
    if (Math.abs(tx - f.x) < 0.5 && Math.abs(ty - f.y) < 0.5) { f.x = tx; f.y = ty; } else busy = true;
    const v = f.x || f.y ? `${f.x.toFixed(1)}px ${f.y.toFixed(1)}px` : '';
    if (v !== f.v) f.layer.style.translate = f.v = v; // untouched shapes cost nothing
  });
  // shortcut: a shape keeps its offset while the pointer rests and its drift carries on; fine for a toy, recompute on a timer if it ever looks off
  frame = busy || (near && t - lastMove < 100) ? requestAnimationFrame(fleeStep) : 0;
  if (!frame) lastT = 0;
}
const fleeWake = () => { if (!frame) frame = requestAnimationFrame(fleeStep); };
document.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || !fleeOn()) return;
  pointer = { x: e.clientX, y: e.clientY }; lastMove = performance.now();
  if (frame) return;
  // asleep: wake only if the pointer is near a shape or one is still pushed, so moving around the notes costs nothing
  measureHomes(lastMove);
  if (fleers.some((f) => f.x || f.y || (f.home && Math.hypot((f.home.l + f.home.r) / 2 - pointer.x, (f.home.t + f.home.b) / 2 - pointer.y) < f.reach))) fleeWake();
}, { passive: true });
document.addEventListener('pointerout', (e) => { if (!e.relatedTarget && pointer) { pointer = null; fleeWake(); } }); // left the window: go home
document.addEventListener('visibilitychange', () => { if (document.hidden) fleeHome(); });
reduce.addEventListener('change', () => { if (reduce.matches) fleeHome(); });
fine.addEventListener('change', () => { if (!fine.matches) fleeHome(); });

chrome.runtime.connect().onMessage.addListener((msg) => { state = msg; render(); });
setInterval(render, 30000); // keeps "12 min" and the strip's clock current
