---
name: ingesting-documents
description: Extracts source documents into readable content with precise references and extraction warnings. Use when Word, PowerPoint, Excel or PDF files supply information for a task or requirements.
---

# Ingesting documents

1. List the authorized inputs and intended use. Keep the originals unchanged. Follow repository rules for confidential data, external services and generated files.
2. Reuse the repository's existing reader and knowledge system when suitable. Check which formats and visual content it actually handles. Otherwise choose available tools; report missing tools instead of claiming extraction succeeded.
3. Record each source path, content hash, format and extraction method. Preserve document order and references to the original:
   - Word: headings, paragraphs, tables and available notes; cite a heading or section.
   - PowerPoint: slide text, tables, available speaker notes and relevant visuals; cite slide numbers.
   - Excel: sheet names, cell ranges, tables, formulas and available stored values. Distinguish formulas from values; do not claim recalculation without evidence.
   - PDF: text and tables with page numbers. Use OCR for scanned pages when available; inspect relevant visuals separately.
4. Record failed extraction, inaccessible pages, skipped images or charts, uncertain OCR and other limits. Inspect the original where the extracted content is incomplete or ambiguous. Never treat missing extraction as proof the content is absent.
5. Check extracted passages and references against the original. Record the coverage and unresolved gaps. Re-extract when the source hash changes.
6. Store the index and extracted material according to the repo's existing conventions and access controls. Pass sources, anchors, warnings and coverage to the next task.

## Related

- [deriving-requirements](../deriving-requirements/SKILL.md) derives candidate requirements from these sources.
- [verifying-claims](../verifying-claims/SKILL.md) checks claims against their evidence.
- [maintaining-workspace-knowledge](../maintaining-workspace-knowledge/SKILL.md) preserves approved knowledge under repository rules.
