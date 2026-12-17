# Guard fix: closed holes and what is left

Goal: `scripts/guard.mjs` blocks real outward acts and not text that names one.

## Result

The nine holes that this file listed are closed. A probe in real shells found 27
lines that the previous version let through, so the fallback was used: the
splitter accepts only flat lines, and every other line gets the plain text check.
Two security reviews of the new version found one hole each; both are closed.
Every hole is a case in `acts` in `runCheck()`.

## How to check a change

```bash
node scripts/guard.mjs --check
node runs/20261217-guard-fix/guard-probe.mjs scripts/guard.mjs <old guard.mjs>
node runs/20261217-guard-fix/guard-fuzz.mjs scripts/guard.mjs <old guard.mjs> 2500 3
```

The probe must print `regressions: 0` and the random test `"regress":0`. The old
guard is `git show 3d245a8:scripts/guard.mjs`, saved next to
`workspace-store.mjs`.

## Left as it is

- The gain is small on this repository: of 11 blocked lines in 583 past commands,
  2 pass now. Most of the others write a script and run it in the same line.
- The old guard and the new one both miss a word built from parts, such as a
  command name from two variables. See the limits in
  `knowledge/modules/guard.md`.
