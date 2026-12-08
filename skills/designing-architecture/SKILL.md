---
name: designing-architecture
description: Evaluates application architecture options against requirements and records decisions and trade-offs. Use when a system needs boundaries, interfaces or a defensible design before implementation.
---

# Designing architecture

1. Read the requirements, existing architecture and decisions. Identify stakeholders, constraints, quality needs, non-goals and unknowns; do not invent facts.
2. Describe system boundaries, responsibilities, interfaces, data flows and trust boundaries. Use the C4 model at the level needed for the decision.
3. Compare viable options against the requirements. State trade-offs, failure modes, operational needs and reasons for the recommendation.
4. Identify risks and assumptions. Assign each a verification method, prototype or decision owner. Do not treat synthetic panel views as evidence.
5. Use the Google design doc skeleton in [document templates](../writing-docs/references/templates.md) for a design note. Record durable decisions as MADR 4.0.0 records with the same templates and the project's approval rules.
6. Check the design against its requirements and existing decisions. Hand implementation slices and their dependencies to [planning-work](../planning-work/SKILL.md); leave unresolved decisions visible.

Keep the artifact proportional to the decision. A small diagram and one decision record can be sufficient.

## Related

- [facilitating-panels](../facilitating-panels/SKILL.md) supplies distinct perspectives.
- [prototyping-ideas](../prototyping-ideas/SKILL.md) tests risky assumptions.
- [writing-docs](../writing-docs/SKILL.md) maintains the resulting documents.
