---
name: component-knowledge-summary
description: Summarize a codebase component, feature, or module into a short, structured knowledge file (purpose, file paths, entry points, dependencies, data flow, gotchas) and save it to the .knowledge/ directory. Use this whenever the user asks to "summarize", "document", "explain", or "write up" a component/feature/module/service for future reference, asks to "add this to knowledge", "make a knowledge doc", "save this as a skill/note", or wants a quick reference they or Claude can reload later instead of re-reading the whole codebase. Trigger even if the user doesn't say the word "knowledge" explicitly — e.g. "give me a rundown of the auth flow with file paths" or "document how the payment module works" both qualify.
---

# Component Knowledge Summary

Turn a codebase component/feature into a short, scannable knowledge file and save it under `.knowledge/` in the project root.

## Workflow

1. **Identify the component.** If the user names it, locate its files (search/grep, check imports, check the directory structure). If ambiguous, ask which component/feature they mean rather than guessing.

2. **Read only what's needed.** Skim the relevant files (entry points, main exports, config) — don't read the entire repo. Look at imports/exports to trace connections.

3. **Determine the filename.**
   - If the user gives a name, slugify it (lowercase, hyphens, no spaces) → `.knowledge/<name>.md`
   - Otherwise, derive a short slug from the component/feature name → `.knowledge/<slug>.md`
   - If `.knowledge/` doesn't exist, create it.

4. **Write the summary** using the format below. Keep every section tight — bullets, not paragraphs. Skip anything obvious from the code itself; only include what saves someone from having to re-read the files.

5. **Save the file** to `.knowledge/<slug>.md`. If a file with that name already exists, ask whether to overwrite, merge, or version it (e.g. `<slug>-2.md`) — don't silently clobber existing knowledge.

6. **Confirm briefly** in chat: what was summarized and where it was saved. Don't repeat the whole file content back in the chat message — the file is the deliverable.

## Output format

```markdown
# <Component/Feature Name>

**Purpose:** 1-2 sentences — what it does and why it exists.

## Files
- `path/to/file.ts` — one-line note on what it does
- `path/to/other.ts` — one-line note on what it does

## Entry points
- `functionName()` / `ClassName` / `ComponentName` — what it's for, who calls it

## Dependencies
- Internal: other modules/services this relies on
- External: libraries, APIs, infra (databases, queues, etc.)

## How it connects
- What calls into this component
- What this component calls out to
- Any important data flow (request → processing → output)

## Gotchas
- Non-obvious behavior, edge cases, silent failure modes, anything that would trip someone up
```

## Rules

- Bullets over prose. Each bullet ≤ ~15 words where possible.
- Every file path mentioned must be a real path you verified exists — never guess or fabricate paths.
- If a section genuinely doesn't apply (e.g. no external dependencies), omit it rather than writing "None."
- Don't include implementation details that are obvious from reading the file name/signature — only include what adds context a newcomer wouldn't get at a glance.
- If the component is large enough that no single short summary does it justice, split into a top-level summary file plus one sub-file per subsystem, and link between them (still all under `.knowledge/`).
- Prefer updating/expanding an existing `.knowledge/<slug>.md` over creating a near-duplicate if the user is re-summarizing the same component after code changes.