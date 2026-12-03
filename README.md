# Rowland Momoh — Portfolio & Blog

My personal space for showcasing what I build, writing about how things work, and keeping a quiet home on the web — clean, minimalistic, and built with care.

## What's Inside

- **Home & Experience:** A clean landing page with a quick intro, my work timeline, featured projects, recent writing, and ways to reach me (including a resume link).
- **Projects:** Case studies and builds written in MDX (`src/content/projects/`) with cover images and live/repo links.
- **Hybrid Blog:** Supports both native MDX articles (`src/content/blog/`) and my writing on Medium. It can pull stories automatically from Medium's RSS feed at build time and merge them with local posts without duplicates.
- **Reading Experience:** Articles support series navigation, related posts, a clean top-of-post share menu, and an RSS feed.
- **Native Comments & Moderation:** A lightweight comment system powered by a Cloudflare Worker, D1, and Turnstile — plus a private `/admin/comments` page for moderating comments without needing a third-party dashboard.
- **About Page:** My background, education, certifications, tech stack, and an interactive sketch-to-color portrait reveal.

## Settings & Customization

Almost everything personal lives in one file: **`src/config/site.ts`**.

From there, you can update:

- **Profile & copy:** Name, greeting, role, location, headline, about statement, email, and resume PDF path.
- **Navigation & socials:** Header links and social profiles.
- **Medium sync:** Set `mediumUsername` (without the `@`) to pull Medium stories automatically at build time, or leave it blank to stick to local posts.
- **Comments:** Point `comments.apiUrl` and `comments.turnstileSitekey` to your own Cloudflare Worker and Turnstile widget.
- **Background:** Experience timeline, education, certifications, and tech stack groups.

To add content:

- **Projects:** Drop an `.mdx` file in `src/content/projects/` and its cover image in `public/images/projects/`.
- **Blog posts:** Add an `.mdx` file in `src/content/blog/` with `source: "local"` (or `source: "medium"` with an `externalUrl` for curated external cards).

## Running It Locally

Built with Astro, Tailwind CSS v4, TypeScript, and `pnpm`.

```bash
pnpm dev       # Start the local dev server
pnpm build     # Build the static site to dist/
pnpm preview   # Preview the production build
pnpm check     # Run Astro & TypeScript checks
```

## Comments Worker (Only If You Touch Comments)

The comment backend lives in `comments-worker/` as a separate Cloudflare Worker. Pushing to Git won't redeploy it unless Workers Builds is connected in Cloudflare — otherwise, deploy it manually from that folder:

```bash
cd comments-worker
pnpm dlx wrangler secret put ADMIN_SECRET   # Password for /admin/comments
pnpm dlx wrangler deploy
```

If `/admin/comments` throws a CORS error in local development, copy `comments-worker/.dev.vars.example` to `comments-worker/.dev.vars` (which sets `ALLOW_LOCALHOST=true`) and run `wrangler dev` locally. Keep `ALLOW_LOCALHOST` set to `"false"` in `comments-worker/wrangler.jsonc` for production.
