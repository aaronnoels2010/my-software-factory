# Templates

Copy a skeleton, delete a section that has nothing true to say, and fill `Basis:` last.

## MAP.md - under 60 lines

```markdown
# Map

What this repo is: <one sentence>

| Module | Owns | Entry point | Page |
| --- | --- | --- | --- |
| <name> | <responsibility in three words> | <path:line> | modules/<name>.md |

## Flows

| Behavior | Entry | Page |
| --- | --- | --- |
| <behavior a user asks about> | <path:line> | flows/<name>.md |

## Decisions

| Id | Decision | Status |
| --- | --- | --- |
| 0001 | <title> | accepted |

## Not here

<what this repo does not do, so a reader stops looking>
```

## Module page - under 120 lines

```markdown
# <module>

Purpose:      <one sentence>
Entry points: <path:line> -> <exported symbol>
Depends on:   <module>, <module>
Depended on by: <module>, <module>

## Invariants

| Invariant | Guarded by |
| --- | --- |
| <what must stay true> | <test path:line> |

## Gotchas

- <the trap, with path:line>

## Open

- <question id from questions.md>

Basis: <path@hash>, <path@hash>
```

## Flow page - under 60 lines, written on the second ask

```markdown
# <behavior>

Entry:      <method and path, or command>   <path:line>

## Steps

1. <action>   <path:line>
2. <action>   <path:line>

## Decisions in the path

| Condition | Result | Where |
| --- | --- | --- |
| <when> | <outcome> | <path:line> |

## Errors

| Code or message | Cause | Where |
| --- | --- | --- |

## Invariants

- <what must stay true>   guarded by <test path:line>

Smoke check: <command or test that proves this flow still works>

Basis: <path@hash>, <path@hash>
```

## Question entry - questions.md

```text
Q-<n> | <the question as asked> | asked in <task or date> | answerable by <evidence needed> | open
```

When it closes, keep the line, change `open` to the page that now holds the answer:

```text
Q-3 | how does login work | asked 2026-12-07 | trace of the handler | flows/login-with-password.md
```

The second time the same question is asked, write the flow page.

## Journal line - journal.md

```text
YYYY-MM-DD | module | fact in one sentence | path:line
```

Do not write a paragraph. One fact per line. The curator merges duplicates.

## Basis hashes

Git repo:

```bash
git hash-object src/auth/session.ts
```

No git:

```bash
shasum -a 256 src/auth/session.ts | cut -c1-12
```
