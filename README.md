# Rowland Momoh — Portfolio & Blog

My personal space for showcasing what I build, writing about how things work, and keeping a quiet home on the web — clean, minimalistic, and built with care.

## What's Inside

- **Home & Experience:** A clean landing page with a quick intro, my work timeline, featured projects, recent writing, and ways to reach me (including a resume link).
- **Projects:** Case studies and builds written in MDX (`src/content/projects/`) with cover images and live/repo links.
- **Hybrid Blog:** Supports both native MDX articles (`src/content/blog/`) and my writing on Medium. It can pull stories automatically from Medium's RSS feed at build time and merge them with local posts without duplicates.
- **Reading Experience:** Articles support series navigation, related posts, a clean top-of-post share menu, an RSS feed, and a built-in voice reader with synced cues (`public/audio-cues/`).
- **Automated Medium Sync, AI Formatting & Audio:** GitHub Actions workflows pull new Medium RSS posts, format them with Groq (`scripts/format-post-ai.mjs`) using the repo's MDX/Shiki conventions and tag list (`src/lib/tags.ts`), and generate WebM/Opus audio hosted on Cloudflare R2 (`scripts/generate-audio.mjs`).
- **Native Comments & Moderation:** A lightweight comment system powered by a Cloudflare Worker and D1 — plus a private `/admin/comments` page for moderating comments without needing a third-party dashboard.
- **About Page:** My background, education, certifications, tech stack, and an interactive sketch-to-color portrait reveal.

## Settings & Customization

Almost everything personal lives in one file: **`src/config/site.ts`**.

From there, you can update:

- **Profile & copy:** Name, greeting, role, location, headline, about statement, email, and resume PDF path.
- **Navigation & socials:** Header links and social profiles.
- **Medium sync:** Set `mediumUsername` (without the `@`) to pull Medium stories automatically at build time, or leave it blank to stick to local posts.
- **Comments:** Point `comments.apiUrl` to your own Cloudflare Worker.
- **Background:** Experience timeline, education, certifications, and tech stack groups.

To add content:

- **Projects:** Drop an `.mdx` file in `src/content/projects/` and its cover image in `public/images/projects/`.
- **Blog posts:** Add an `.mdx` file in `src/content/blog/` with `source: "local"` (or `source: "medium"` with an `externalUrl` for curated external cards).

## Running It Locally

Built with Astro, Tailwind CSS v4, TypeScript, and `pnpm`.

```bash
pnpm install   # Install dependencies
pnpm dev       # Start the local dev server
pnpm build     # Build the static site to dist/
pnpm preview   # Preview the production build
pnpm check     # Run Astro & TypeScript checks
```

## Blog Automation (Medium Sync, AI Formatting & Audio)

Two GitHub Actions workflows automate publishing from Medium:

1. **Sync Medium RSS (`.github/workflows/sync-medium.yml`):** Runs twice daily at `06:17` and `18:17 UTC` (and via manual dispatch). Imports new Medium RSS posts, runs AI formatting on newly added/modified posts, formats with Prettier, runs `pnpm check` and `pnpm build`, and commits to `main`.
2. **Generate Voice Reader Audio (`.github/workflows/generate-audio.yml`):** Runs automatically whenever **Sync Medium RSS** completes successfully, on pushes to `src/content/blog/**`, and via manual dispatch. Synthesizes WebM/Opus audio with Edge TTS, uploads it to Cloudflare R2, and writes cue timestamps to `public/audio-cues/`.

Useful local commands:

```bash
pnpm import:medium                                          # Import new Medium RSS posts
pnpm format:post-ai -- --changed                            # AI-format changed blog posts (or --slug=<slug>)
pnpm generate:audio -- --slug=<slug> --force                # Regenerate audio for a single post
```

### Environment Variables & Secrets

Copy `.env.example` to `.env` for local runs, and configure these as GitHub Actions repository secrets for the workflows:

- `GROQ_API_KEY`: Used by `scripts/format-post-ai.mjs` (falls back across `openai/gpt-oss-120b` → `qwen/qwen3.8-27b` → `openai/gpt-oss-20b`, overridable via `GROQ_MODEL`). If unset, AI formatting is skipped gracefully.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`: Cloudflare R2 credentials used by `scripts/generate-audio.mjs` to upload `.webm` audio files.

## Comments Worker (Only If You Touch Comments)

The comment backend lives in `comments-worker/` as a separate Cloudflare Worker. Pushing to Git won't redeploy it unless Workers Builds is connected in Cloudflare — otherwise, deploy it manually from that folder:

```bash
cd comments-worker
pnpm dlx wrangler secret put ADMIN_SECRET   # Password for /admin/comments
pnpm dlx wrangler deploy
```

If `/admin/comments` throws a CORS error in local development, copy `comments-worker/.dev.vars.example` to `comments-worker/.dev.vars` (which sets `ALLOW_LOCALHOST=true`) and run `wrangler dev` locally. Keep `ALLOW_LOCALHOST` set to `"false"` in `comments-worker/wrangler.jsonc` for production.

## License

The source code is licensed under the [MIT License](./LICENSE). If you fork this repo for your own site, please replace the personal content, resume, photos, analytics token, and branding in `src/config/site.ts`, `src/content/`, and `public/`.
