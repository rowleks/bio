# AGENTS.md

Instructions for coding agents working in this repository (`bio-portfolio`).

## Tech Stack

- **Framework**: Astro (`astro`) with MDX, RSS, and Sitemap integrations
- **Styling**: Tailwind CSS v4 (`@tailwindcss/vite`, `@tailwindcss/typography`) configured in `src/styles/global.css`
- **Language**: TypeScript (`@astrojs/check`)
- **Formatting**: Prettier (`prettier-plugin-astro`, `prettier-plugin-tailwindcss`)
- **Git Hooks**: Husky + `lint-staged`
- **Package Manager**: `pnpm`

## Commit & Pre-Commit Checklist

> **Skip checks for minor changes:** Do not run `pnpm check`, `pnpm fix:tailwind`, or `pnpm build` for minor edits (e.g., copy tweaks, small UI adjustments, or documentation updates like `README.md` / `AGENTS.md`). Reserve the full checklist for substantial code/styling changes or right before creating a git commit.

Before creating a git commit, complete all of the following steps in order:

1. **Format with Prettier**
   - Run `pnpm format:check` (or `pnpm format` to auto-format).
   - Ensure all modified `.astro`, `.ts`, `.tsx`, `.js`, `.css`, `.json`, `.md`, and `.mdx` files pass formatting and Tailwind class sorting.

2. **Run Astro & TypeScript Checks**
   - Run `pnpm check` (`astro check`).
   - Resolve all TypeScript and Astro diagnostic errors or warnings before committing.

3. **Verify Tailwind Canonical Classes & Production Build**
   - Run `pnpm fix:tailwind` to ensure all Tailwind CSS classes use their canonical forms (e.g., `ease-calm`, `aspect-16/10`, `tracking-tight`).
   - Run `pnpm build` (`astro build`).
   - Inspect the build logs carefully and ensure there are **no Tailwind CSS warnings** (such as unknown/invalid utility classes, unresolved `@theme` tokens, or CSS/LightningCSS warnings) and no Astro/Vite build errors or warnings.

4. **Verify Styling Conventions**
   - Use Tailwind v4 theme tokens defined in `src/styles/global.css` (e.g. `canvas`, `ink`, `hairline`, `font-sans`, `font-mono`) rather than hardcoded colors where theme tokens apply.
   - Avoid arbitrary or misspelled utility classes that trigger Tailwind CSS warnings or fail to generate styles.

5. **Commit via Git Hooks (Do Not Bypass)**
   - Before the first `git commit` in a remote session, run `gh auth status` once so Git uses the connected GitHub account's author identity instead of the default VM author.
   - Stage your files and run `git commit`.
   - Husky's `.husky/pre-commit` hook runs `pnpm exec lint-staged`, which runs `prettier --write` on staged files.
   - Never pass `--no-verify` to `git commit` unless the user explicitly instructs you to.
   - If `lint-staged` or `pnpm format` modifies files, verify `git status` and re-run `pnpm check` if code files changed.
