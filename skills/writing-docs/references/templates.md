# Templates

Canonical skeletons. Copy the one you need and delete a section only when it
has nothing true to say. Each cites the standard it comes from.

## Decision record - MADR 4.0.0

```markdown
# <NNNN>. <short title of the decision>

- Status: proposed | accepted | rejected | superseded by ADR-NNNN
- Date: YYYY-MM-DD
- Deciders: <names or roles>

## Context and Problem Statement

<the forces at play, in two or three sentences>

## Considered Options

1. <option>
2. <option>

## Decision Outcome

Chosen option: "<option>", because <the load-bearing reason>.

### Consequences

- Good: <what improves>
- Bad: <what it costs, and when to revisit>

## Pros and Cons of the Options

### <option>

- Good: <...>
- Bad: <...>
```

## README - Standard Readme

```markdown
# <project>

<short description: one sentence, no heading>

<optional long description: what it does, for whom>

## Table of Contents

- [Background](#background)
- [Install](#install)
- [Usage](#usage)
- [License](#license)

## Background

<why this exists; only if it adds real value>

## Install

    <command that was run>

## Usage

    <command that was run, with real output>

## License

SPDX identifier, for example MIT.
```

## Design note - Google design doc

```markdown
# <title>

## Context

<the problem, and what exists today>

## Goals

- <outcome that can be checked>

## Non-goals

- <what this explicitly does not do>

## Design

<the mechanism; how data and control flow>

## Alternatives

- <option> - rejected because <reason>

## Risks

- <risk> - <likelihood> - <mitigation>

## Open questions

- <question, who decides>
```

## Runbook - Google SRE playbook

```markdown
# <service> runbook

## Service

<what it does, who owns it, where it runs>

## Alerts

| Alert | Threshold | Meaning |
| --- | --- | --- |
| <name> | <condition> | <what is wrong> |

## First response

1. <check that confirms or clears the alert>

## Diagnose

1. <command -> what a healthy result looks like>

## Mitigate

1. <action that reduces user impact>

## Escalate

<who, after how long, with which evidence>

## Rollback

    <command that was run in staging>
```

## Changelog - Keep a Changelog 1.1.0

```markdown
# Changelog

All notable changes to this project will be documented in this file.
The format is based on Keep a Changelog 1.1.0, and this project adheres to
Semantic Versioning 2.0.0.

## [Unreleased]

### Added
- <change, phrased for a reader>

## [1.0.0] - YYYY-MM-DD

### Added
### Changed
### Deprecated
### Removed
### Fixed
### Security
```

Only Added, Changed, Deprecated, Removed, Fixed and Security are allowed as
groups. Newest version first. No git log dumped in.

## API reference - OpenAPI 3.1.0

Do not write API reference by hand. Keep the spec in `openapi.yaml` and
generate the page. A hand-written page drifts from the spec on the first change.
