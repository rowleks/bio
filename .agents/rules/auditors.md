---
trigger: always_on
---

# Post-Change Auditor Subagents

After completing **substantial code, styling, or configuration changes** (and before wrapping up or creating a git commit), invoke the available auditor subagents in parallel via `invoke_subagent`:

- `performance-auditor`
- `security-auditor`
- `code-quality-auditor`

**Skip** invoking them for minor edits (e.g., copy tweaks, blog post content edits, small UI/CSS adjustments, or documentation updates like `README.md` / `AGENTS.md`).

Address any valid **High** or **Critical** findings (or report them clearly to the user if a trade-off or decision is needed) before finishing.
