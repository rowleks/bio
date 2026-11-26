# Personal Portfolio & Hybrid Blog

A calm, minimalistic portfolio and blog built with **Astro**, **Tailwind CSS v4**, **MDX Content Collections**, and native **`<ClientRouter />` View Transitions**.

## Quick Start

```bash
pnpm dev       # Start local dev server
pnpm check     # Run Astro & TypeScript checks
pnpm build     # Build static production site to dist/
pnpm preview   # Preview the production build locally
```

## Customizing Your Content

1. **Personal details & links:** Edit `src/config/site.ts` (name, role, bio, email, navigation, social links).
2. **Adding projects:** Add `.mdx` files to `src/content/projects/` and cover images to `public/images/projects/`.
3. **Adding native blog posts:** Add `.mdx` files to `src/content/blog/` with `source: "local"`.
4. **Showcasing Medium articles (two ways):**
   - **Curated cards:** Create a short `.mdx` file in `src/content/blog/` with `source: "medium"` and `externalUrl: "https://medium.com/..."`.
   - **Automatic RSS sync:** Set `mediumUsername` (without `@`) in `src/config/site.ts`. At build time, `src/lib/blog.ts` fetches `https://medium.com/feed/@<username>`, merges your stories with local posts, and deduplicates automatically.
