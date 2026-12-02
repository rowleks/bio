---
trigger: always_on
---

# Post-Change Auditor Subagents

Invoke the available auditor subagents in parallel via `invoke_subagent` **only for critical or large-scale changes** (e.g., auth/security-sensitive flows, worker/API changes, architectural refactors, build/config overhauls) or otherwise **at the primary agent's discretion** when a dedicated review is warranted:

- `performance-auditor`
- `security-auditor`
- `code-quality-auditor`

When invoking them, use `Model: "pro"` for deeper review (or omit `Model` to inherit the active model).

**Skip** invoking them for routine, localized, or minor edits (e.g., copy tweaks, blog post content edits, small UI/CSS adjustments, single-component updates, or documentation updates like `README.md` / `AGENTS.md`) to conserve tokens.

Address any valid **High** or **Critical** findings (or report them clearly to the user if a trade-off or decision is needed) before finishing.
