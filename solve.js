// Fast drop-in for makefun-diff 1.0.0.
//
// Same answer as makefun-diff's diffPatch({ old, new }) on every input, computed
// faster: every distinct line is mapped once to a small integer id (one shared
// Map for both texts, so equality is exact — Map keys are the full strings),
// and the Myers search runs on those ids with flat Int32Array V snapshots per
// d. The search is the reference's forward greedy Myers, step for step: same
// diagonals, same furthest-into-old rule, deletion on a tie, no move past
// either text's end, no edge-diagonal pruning, full snake after every step.
// The run list is rebuilt by backtracking the stored snapshots with the same
// choice rule, and the patch is rendered with the reference's own logic.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** The op of a kept, a deleted and an inserted line, as the patch writes them. */
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/**
 * The runs of the edit script of aId into bId: [{ kind, count }], in order.
 * aId/bId are the line-id arrays of the middle slices (prefix/suffix already
 * stripped), n/m their lengths. Forward Myers on ids, Int32Array V snapshots
 * per d, then backtrack with the same choice rule.
 */
function editRuns(aId, bId, n, m) {
  const trace = [];
  // d = 0: the snake from (0, 0).
  let row = new Int32Array(1);
  let x = 0;
  while (x < n && x < m && aId[x] === bId[x]) x++;
  row[0] = x;
  trace.push(row);
  let dFinal = 0;
  if (x !== n || x !== m) {
    let found = false;
    for (let d = 1; d <= n + m && !found; d++) {
      const prev = trace[d - 1];
      const cur = new Int32Array(d + 1);
      for (let ki = 0; ki <= d; ki++) {
        const k = -d + 2 * ki;
        // trace[d-1][k-1] is prev[ki-1], trace[d-1][k+1] is prev[ki]; -1 = no path.
        const prevKm1 = ki - 1 >= 0 ? prev[ki - 1] : -1;
        const prevKp1 = ki <= d - 1 ? prev[ki] : -1;
        const canRemove = prevKm1 >= 0 && prevKm1 < n;
        const canAdd = prevKp1 >= 0 && prevKp1 - k <= m;
        if (!canRemove && !canAdd) {
          cur[ki] = -1;
          continue;
        }
        // Furthest into the old text; deletion on a tie. In X terms the
        // deletion candidate reaches prevKm1 + 1, the insertion prevKp1.
        const bd = canRemove ? prevKm1 : -2;
        const bi = canAdd ? prevKp1 - 1 : -2;
        let xx = bd >= bi ? prevKm1 + 1 : prevKp1;
        let y = xx - k;
        while (xx < n && y < m && aId[xx] === bId[y]) {
          xx++;
          y++;
        }
        cur[ki] = xx;
        if (xx === n && y === m) {
          dFinal = d;
          found = true;
          break;
        }
      }
      trace.push(cur);
    }
    if (!found) throw new Error('makefun-diff: the search ended without reaching both ends');
  }

  // Backtrack from (dFinal, kFinal = n - m) with the same choice rule.
  const rev = [];
  let d = dFinal;
  let k = n - m;
  x = trace[d][(k + d) / 2];
  while (d > 0) {
    const prev = trace[d - 1];
    const ki = (k + d) / 2;
    const prevKm1 = ki - 1 >= 0 ? prev[ki - 1] : -1;
    const prevKp1 = ki <= d - 1 ? prev[ki] : -1;
    const canRemove = prevKm1 >= 0 && prevKm1 < n;
    const canAdd = prevKp1 >= 0 && prevKp1 - k <= m;
    const bd = canRemove ? prevKm1 : -2;
    const bi = canAdd ? prevKp1 - 1 : -2;
    let xEdit;
    let prevK;
    let kind;
    if (bd >= bi) {
      xEdit = prevKm1 + 1;
      prevK = k - 1;
      kind = DELETE;
    } else {
      xEdit = prevKp1;
      prevK = k + 1;
      kind = INSERT;
    }
    const keep = x - xEdit;
    if (keep > 0) rev.push({ kind: KEEP, count: keep });
    rev.push({ kind, count: 1 });
    x = kind === DELETE ? prevKm1 : prevKp1;
    k = prevK;
    d--;
  }
  if (x > 0) rev.push({ kind: KEEP, count: x });
  rev.reverse();
  const runs = [];
  for (const r of rev) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // One shared Map: every distinct line string gets one small integer id.
  const ids = new Map();
  let nextId = 0;
  const aId = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let id = ids.get(a[i]);
    if (id === undefined) {
      id = nextId++;
      ids.set(a[i], id);
    }
    aId[i] = id;
  }
  const bId = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    let id = ids.get(b[i]);
    if (id === undefined) {
      id = nextId++;
      ids.set(b[i], id);
    }
    bId[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aId[prefix] === bId[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aId[n - 1 - suffix] === bId[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(aId.subarray(prefix, n - suffix), bId.subarray(prefix, m - suffix), n - prefix - suffix, m - prefix - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}
