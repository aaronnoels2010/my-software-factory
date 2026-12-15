# Result envelope

Version: 1
Schema: `<factory>/scripts/report-schema.json`
Checker: `<factory>/scripts/check-report.mjs`

Every reply ends with this block. A skill's own Output block is the work
result. The envelope closes the reply.

```text
Outcome:       done | blocked | candidate | answered
Chain:         <skill> -> <skill>
Tiers used:    <slice: tier/agent, retries>
Evidence:      <command -> exit code | path:line>
Changed:       <paths> | none
Docs impact:   <paths | none, because ...>
Assumed:       <decisions taken without a person> | none
Blocked:       <item -> what would unblock> | none
Not verified:  <what did not run> | none
Learned:       <route row, gap or journal line> | none
```

## Rules

- All ten fields are present and not empty.
- Outcome is `done`, `blocked`, `candidate` or `answered`. A question ends
  `answered`. A decision for an owner ends `candidate`.
- Outcome `done` needs `-> exit 0` in Evidence.
- Outcome `blocked` needs a Blocked item other than `none`.
- Chain names skills that exist in `skills/`.
- Tiers used names a tier: T1, T2 or T3.

Check the envelope before you ship the reply. A file can hold other text
around the block:

```bash
node <factory>/scripts/check-report.mjs reply.txt
node <factory>/scripts/check-report.mjs < reply.txt
node <factory>/scripts/check-report.mjs --check
```
