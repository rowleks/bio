---
name: agent-friendly-astro
description: >-
  Keep this Astro portfolio and blog agent-friendly with .md endpoints,
  /llms.txt, HTML alternate discovery links, and Cloudflare static-asset
  headers. Use when adding new pages, content collections, or updating routes.
---

# Making This Astro Site Agent-Friendly

Use this guide whenever adding new pages, routes, or content collections so AI agents and LLMs can read clean Markdown instead of HTML boilerplate.

## 1. Shared Markdown Helpers (`src/lib/markdown.ts`)

Reuse the helpers in [src/lib/markdown.ts](file:///c:/Users/Rolex/Desktop/projects/bio/src/lib/markdown.ts) instead of duplicating response or URL logic:

- `textResponse(body, contentType?)`: returns a `Response` with `text/markdown; charset=utf-8` by default (pass `'text/plain; charset=utf-8'` for `/llms.txt`).
- `absolutizeMarkdownUrls(markdown, siteOrigin)`: rewrites root-relative Markdown links/images (`](/...)`) to absolute URLs using `resolveSiteOrigin(site)` from [src/lib/seo.ts](file:///c:/Users/Rolex/Desktop/projects/bio/src/lib/seo.ts).
- `readEntryMarkdown(filePath, id, siteOrigin)`: reads a content collection `.md`/`.mdx` file from disk via `node:fs/promises` and absolutizes relative links.

## 2. Markdown Endpoints (`.md.ts`)

Every public HTML page should have a matching `.md.ts` static endpoint:

- **Content collections:**
  - Blog posts: [src/pages/blog/[id].md.ts](file:///c:/Users/Rolex/Desktop/projects/bio/src/pages/blog/%5Bid%5D.md.ts) uses `getLocalBlogEntries()` so drafts and external-only Medium stubs are excluded.
  - Projects: [src/pages/projects/[id].md.ts](file:///c:/Users/Rolex/Desktop/projects/bio/src/pages/projects/%5Bid%5D.md.ts) serves all entries from `getCollection('projects')`.
- **Static & index pages:**
  - [src/pages/index.md.ts](file:///c:/Users/Rolex/Desktop/projects/bio/src/pages/index.md.ts) (`/index.md`)
  - [src/pages/about/index.md.ts](file:///c:/Users/Rolex/Desktop/projects/bio/src/pages/about/index.md.ts) (`/about/index.md`)
  - [src/pages/blog/index.md.ts](file:///c:/Users/Rolex/Desktop/projects/bio/src/pages/blog/index.md.ts) (`/blog/index.md`)
  - [src/pages/projects/index.md.ts](file:///c:/Users/Rolex/Desktop/projects/bio/src/pages/projects/index.md.ts) (`/projects/index.md`)
- **Private / admin pages:** Do **not** expose `/admin/*` as `.md` or include it in `/llms.txt`.

When adding a new public page (e.g. `src/pages/now/index.astro`), add a matching `src/pages/now/index.md.ts` endpoint using absolute URLs.

## 3. HTML Discovery (`BaseLayout.astro`)

Pass `markdownUrl` to `<BaseLayout>` in [src/layouts/BaseLayout.astro](file:///c:/Users/Rolex/Desktop/projects/bio/src/layouts/BaseLayout.astro) on every public page that has a `.md` endpoint:

```astro
<BaseLayout title="Now" markdownUrl="/now/index.md">
```

`BaseLayout` automatically resolves `markdownUrl` against `siteOrigin` and emits:

```html
<link rel="alternate" type="text/markdown" title="..." href="https://.../now/index.md" />
```

## 4. `/llms.txt` Index (`src/pages/llms.txt.ts`)

[src/pages/llms.txt.ts](file:///c:/Users/Rolex/Desktop/projects/bio/src/pages/llms.txt.ts) generates `/llms.txt` at build time from `siteConfig`, `getCollection('projects')`, and `getAllPosts()`.

- Keep all links absolute (using `resolveSiteOrigin(site)`).
- Point local pages, projects, and localized articles to their `.md` URLs; point un-synced external Medium posts to `post.href`.
- Update `## Pages` in `llms.txt.ts` whenever adding a new top-level public page.

## 5. Cloudflare Static Asset Headers (`public/_headers`)

[public/_headers](file:///c:/Users/Rolex/Desktop/projects/bio/public/_headers) sets `Content-Type` and caching for static asset deployment on Cloudflare Workers:

- `/*.md` → `Content-Type: text/markdown; charset=utf-8`
- `/llms.txt` → `Content-Type: text/plain; charset=utf-8`

Note: `wrangler.jsonc` uses static assets without a Worker `main` entrypoint, so `Accept: text/markdown` header-based content negotiation is not active unless a Worker script is added later.

## 6. Verification

After adding or modifying `.md.ts` endpoints, `llms.txt.ts`, or `BaseLayout.astro`:

1. Run `pnpm format`
2. Run `pnpm check`
3. Run `pnpm build` and confirm the new `.md` routes and `/llms.txt` appear in `dist/`
