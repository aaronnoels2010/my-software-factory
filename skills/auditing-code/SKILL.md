---
name: auditing-code
description: Audits a whole repository for security, dependency, data and debt risk and reports findings with severity, CWE or standard reference, and file and line evidence. Use when a project needs a risk pass beyond one diff, before a release, or when the user asks for a security or quality audit.
---

# Auditing code

Audit the repository, not the last change.

Track this checklist:

```text
- [ ] 1. Inventory: entry points, trust boundaries, data stores, dependencies
- [ ] 2. Security pass against OWASP Top 10 (2021) and ASVS 5.0.0
- [ ] 3. Dependency pass: advisories and unpinned versions
- [ ] 4. Correctness and debt pass
- [ ] 5. Test gaps named, and every finding carries evidence
- [ ] 6. Triage recorded; each fix re-audited
```

1. Build the inventory first. A finding outside the inventory is unranked, and an unranked finding is noise.
2. Security pass. Follow each input from its entry point to its sink. Authentication, authorization, injection, deserialization, secrets, transport, logging of personal data.
3. Dependency pass. Read the lockfile, then check the advisory database for each direct dependency. Report an unpinned version as a risk even with no advisory.
4. Correctness and debt pass. Error handling that loses data, retries without limits, dead code, duplicated logic, tests that assert nothing.
5. Rank. Security findings carry a CVSS 4.0 base score and a CWE id. Other findings carry Critical, High, Medium or Low, defined by blast radius and likelihood.

This skill does not edit. Report only; the fix runs through [implementing-changes](../implementing-changes/SKILL.md). The audit job type runs all three stations: this pass, the fixes, then this pass again on the fixed paths.

State the sample. A full audit of a large repo is not one pass; say which directories you covered and which you skipped.

Never paste a secret value into the report. Give the file, the line and the variable name.

A finding needs a path to reach it: an input source, a trace, or a command. Without that, mark it "unconfirmed".

## Triage and fix

A finding is not closed when it is written. Triage every finding:

| Action | When | Where it goes |
| --- | --- | --- |
| fix now | Critical or High, and inside the run's level | one slice per finding, through implementing-changes |
| accept | the fix costs more than the risk | `knowledge/accepted-risks.md` |
| defer | it needs a person or a later release | the report's Blocked section |

One accepted risk per line: `YYYY-MM-DD | finding | path:line | reason | owner | review by`. The loop proposes an acceptance; only a person grants it. Until then it stays `candidate`.

After the fixes, re-audit the fixed paths with the same method. A fix that was not re-audited is not closed.

The report goes to a fresh-context reviewer before it ships; the reviewer is never the auditor.

## Output

```text
Scope:      <dirs covered, dirs skipped>
Method:     <standards used and versions>
Critical:   <path:line -> CWE/CVSS or blast radius -> impact>
High:
Medium:
Low:
Deps:       <package@version -> advisory id or "no advisory, unpinned">
Test gaps:  <behavior with no test that would catch a break>
Triage:     <fixed / accepted-candidate / deferred, counts and ids>
Re-audit:   <paths re-checked -> result, or "none">
Note:       <what this audit could not see, e.g. runtime config, infra>
```

## Related

- [reviewing-code](../reviewing-code/SKILL.md) audits one diff; this skill audits the repository.
- [verifying-changes](../verifying-changes/SKILL.md) proves a fix after it lands.
- [implementing-changes](../implementing-changes/SKILL.md) runs the fix for each finding.
