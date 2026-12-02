# TODO

Future tasks and improvements for `bio-portfolio`. Check items off (`- [x]`) as they are completed.

## Domain & Deployment

- [x] **Switch to a custom domain** — Replace `https://bio.momohrowland.workers.dev` with `https://rowlandmomoh.com` across the codebase and Cloudflare:
  - [x] Update `site` in `astro.config.mjs`
  - [x] Update `siteOrigin` fallback (`siteConfig.siteUrl`) in `src/config/site.ts` (shared by `BaseLayout.astro`, `rss.xml.ts`, and `rss/index.astro`)
  - [x] Configure the custom domain in Cloudflare Workers (`rowlandmomoh.com` → `bio`, `api.rowlandmomoh.com` → `bio-comments`, plus Turnstile/CORS)
- [ ] **Update Vetdraft URL to custom domain** — Replace `https://vetdraft-orcin.vercel.app/` with the real Vetdraft domain in:
  - [ ] `src/content/projects/vetdraft.mdx` (`liveUrl`)
  - [ ] `src/pages/about/index.astro`

## RSS & Writing

- [ ] **Cap `/rss.xml` to the latest 20 posts** — Once the blog grows past ~40–50 posts (and aggregators like Inoreader/Feedly have cached `<content:encoded>` for existing posts), slice `sortedPosts.slice(0, 20)` in `src/pages/rss.xml.ts`.
- [ ] **Substack newsletter integration** — Sync Substack RSS issues into the blog or add a minimal, theme-matched newsletter signup CTA at the bottom of articles and on the home/writing pages.
- [ ] **Review automated Medium & audio workflows** — Check `.github/workflows/sync-medium.yml` and `.github/workflows/generate-audio.yml` to make sure scheduled runs and commit behavior match your workflow.

## Portfolio & Operations

- [ ] **Add CI check workflow** — Add a GitHub Action that runs `pnpm format:check`, `pnpm check`, and `pnpm build` on pushes and pull requests.
- [ ] **Add privacy-friendly analytics** — Set up Cloudflare Web Analytics (cookie-free, lightweight) once on the custom domain.
- [ ] **Optional `/now` or `/uses` page** — Add a minimal page sharing what you're currently building/learning or your tools and AI workflow setup.
