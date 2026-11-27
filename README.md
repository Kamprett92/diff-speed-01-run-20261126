[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Kamprett92/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Kamprett92/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# diff-speed-01-run-20261126

A faster drop-in for makefun-diff 1.0.0: `solve.js` exports `run(input)`, which
returns exactly what makefun-diff's `diffPatch({ old, new })` returns for every
input — the same patch string, byte for byte — in about a third of the time.

## Approach

The reference spends its time on two things: comparing lines as strings, and
allocating a new path object (plus a linked list of run components) for every
step of the Myers search. This entry removes both costs while running the
reference's search step for step, so the chosen edit script is identical.

1. **Line-id mapping.** Every distinct line string is mapped once to a small
   integer id, with one shared `Map` for the old and the new text. Map keys
   are the full line strings, so the mapping is exact — no hashing scheme, no
   collisions possible. All Myers comparisons then become `int === int` on
   `Int32Array`s.
2. **Flat-array Myers with the exact tie-break.** The forward greedy Myers
   search from the reference is reproduced exactly: for `d = 0, 1, 2, ...` and
   diagonals `k = x - y` from `-d` to `d` in steps of 2, the furthest point
   on `k` is one old line past the `(d-1)`-point on `k-1` (a deletion) or one
   new line past the `(d-1)`-point on `k+1` (an insertion), whichever lies
   further into the old text, deletion on a tie; a move past either text's
   end is no candidate; no edge-diagonal pruning; from that point every run
   of equal lines is followed as far as it goes; the first path to reach both
   ends is the script. The `V` array of each `d` is kept as one flat
   `Int32Array` snapshot per `d` (`-1` = no path), so the search allocates
   no objects at all in its hot loop.
3. **Backtrack with the same choice rule.** The run list is rebuilt by
   walking the stored snapshots backwards from `(dFinal, kFinal = n - m)`,
   re-applying the same furthest-into-old / deletion-on-tie rule at each
   step, recording each step's snake (`KEEP`) and its single edit
   (`DELETE`/`INSERT`); the `d = 0` remainder is `KEEP`. Adjacent runs of
   the same kind are merged, exactly as the reference's path components
   merge.
4. **Reference rendering.** The common prefix, then the common suffix of
   what is left, are stripped before the search (compared on ids), and the
   patch is rendered with the reference's own logic: the
   `makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I` header, `@`
   hunk headers, `=`/`-`/`+` lines with deletions before insertions in each
   change run, up to 3 kept lines of context, hunks merged when at most 6
   kept lines apart, and a `%` line after a line that ends its text without
   a newline.

What is deliberately *not* done: no bidirectional or Hirschberg Myers and no
histogram or other algorithm — any of those can pick a different script than
the reference on some input. Only the forward Myers above, with the exact
tie-break, reproduces makefun-diff on every input.

## Layout

- `solve.js` — the entry: `run(input)` as described above (ES module, no
  dependencies).
- `main.ts` — the harness driver (the house baseline's driver, unchanged):
  reads `/input/cases.json`, answers each case with `run`, writes
  `/output/answers.json`. It also turns V8's incremental marking off before
  importing `solve.js`, as the baseline does.
- `package.json` — `{"type": "module"}`.
- `LICENSE` — MIT.

## Verification

- Practice set (kit `practice/input/cases.json`): all 4 answers match
  `practice/reference/expected.json` byte for byte.
- Fuzzed against the reference `diffPatch` directly: 780 random small cases
  (0–40 lines, small alphabet with heavy repetition, random edits, random
  trailing-newline presence, occasional CRLF) per seed over 3 seeds, plus 30
  medium cases (100–500 lines), targeted edge cases (empty/empty,
  empty/non-empty, identical, single line without newline, `"\n"` only, all
  lines equal, all lines different, repeated-line runs grown/shrunk, swapped
  blocks), and 12 large stress cases (2,000–5,000 lines, 200–800 edits) —
  2,352 cases in total, **0 mismatches**.
- Speed (same machine, 4 practice cases): the reference takes ~1.30 s of
  CPU in steady state; this entry takes ~0.39 s — about **3.3× faster**.
