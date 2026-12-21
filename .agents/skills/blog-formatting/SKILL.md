---
name: blog-formatting
description: >-
  Format and annotate MDX blog posts in src/content/blog/ using this repo's
  Shiki transformers, file-title headers, diff/focus/error annotations, and
  Prettier/MDX conventions. Use when creating, editing, or reviewing blog posts.
---

# Blog Post Code Formatting & Shiki Annotations

Use this guide whenever creating, editing, or formatting MDX blog posts in `src/content/blog/`.

## 1. File & Directory Headers (`title="..."`)

Add `title="path/to/file"` on fenced code blocks whenever the snippet belongs to a named file (especially in multi-file tutorials):

````markdown
```js title="src/worker.js"
// code here
```
````

- **Move file-path comments out of the code:** Replace top-of-block comments like `// .vscode/settings.json` with `title=".vscode/settings.json"` so copied code stays clean.
- **Infer filenames from nearby prose:** When the sentence right before a code block names a file (e.g. "called `sync-medium.yml`" or "Now `worker.ts` becomes:"), add `title="sync-medium.yml"` (or the full path when known from the post/repo) on the fence.
- Rendered at build time by `transformerCodeTitle()` in [astro.config.mjs](file:///c:/Users/Rolex/Desktop/projects/bio/astro.config.mjs) with the copy button docked in the header.

## 2. Shiki Annotations

All of the following are enabled in `astro.config.mjs` (and styled in [src/styles/global.css](file:///c:/Users/Rolex/Desktop/projects/bio/src/styles/global.css) and RSS output):

| Purpose | Inline Notation | Fence Meta | Notes |
| :--- | :--- | :--- | :--- |
| Added / removed lines | `// [!code ++]`, `// [!code --]` (or `#`) | — | Use when evolving an earlier block or showing before/after changes |
| Neutral line highlight | `// [!code highlight]` / `:N` | ```` ```lang {1,3-5} ```` | Use fence meta for `json` / `jsonc` / `text` |
| Bug / pitfall line | `// [!code error]` / `:N` | — | Vivid crimson; use for broken/anti-pattern lines instead of `// Oops!` comments |
| Caution / suboptimal line | `// [!code warning]` / `:N` | — | Amber; use for risky/unvalidated lines instead of `// Not ideal...` comments |
| Focus spotlight | `// [!code focus]` / `:N` | — | Dims non-focused lines (`0.42`, full on hover); use when repeating setup boilerplate |
| Word highlight | `// [!code word:name]` | — | Highlights a specific identifier/keyword across the block |

## 3. Critical Nuances & Gotchas

1. **Existing inline comments (Shiki v3):**
   If a line already ends with a comment, put the directive **inside** that comment rather than adding a second `//`:
   ```js
   const copy = { ...original } // Now it's a real copy [!code ++]
   ```

2. **Dockerfile & JSON (no inline comments after instructions):**
   - `dockerfile` does **not** treat `#` after `FROM`, `RUN`, or `COPY` as a comment. Put `# [!code --]` / `# [!code ++]` on a **standalone line directly above** the target instruction (Shiki strips the comment line and applies the class to the next line):
     ````markdown
     ```dockerfile title="Dockerfile"
     # [!code --]
     FROM node:24
     # [!code ++]
     FROM node:24-bullseye-slim
     ```
     ````
   - `json` has no comments; use `jsonc` + fence meta `{lines}` (1-indexed), e.g. ```` ```jsonc {4-12} title=".vscode/settings.json" ````.

3. **Prettier + opening braces (`{`):**
   Prettier wraps trailing `// [!code ++]` comments onto a new line after `{`, which moves the diff onto a blank line. Put `{/* prettier-ignore */}` (MDX comment syntax, **not** `<!-- -->`) directly above any fenced block that has `// [!code ...]` on `{` lines:
   ````markdown
   {/* prettier-ignore */}
   ```js title="queue.js"
   const q = new Queue('webhooks', {
     defaultJobOptions: { // [!code ++]
       attempts: 5, // [!code ++]
     }, // [!code ++]
   })
   ```
   ````

4. **Partial YAML snippets + Prettier:**
   If a YAML block omits parent keys (like `jobs:` / `steps:`), Prettier will re-indent the steps under the wrong key (e.g. `workflow_dispatch:`). Either include the parent keys or add `{/* prettier-ignore */}` directly above the fence.

5. **Comment hygiene:**
   - Don't over-annotate standalone one-off examples or short CLI commands.
   - Remove redundant placeholder comments (`// Before updating user`, `// Keep previous imports`) when diffs or `title="..."` already convey the context.

## 4. Verification

- Check formatting:
  ```powershell
  pnpm exec prettier --check src/content/blog/<file>.mdx
  ```
- If you edited code/config or want to verify Shiki stripped every directive cleanly:
  ```powershell
  $env:ASTRO_TELEMETRY_DISABLED="1"; pnpm build
  ```
  Confirm no literal `[!code` text appears in `dist/blog/<slug>/index.html` or `dist/rss.xml`.
