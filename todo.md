# TODO

Future tasks and improvements for `bio-portfolio`. Check items off (`- [x]`) as they are completed.

## Domain & Deployment

- [ ] **Update Vetdraft URL to custom domain** — Replace `https://vetdraft-orcin.vercel.app/` with the real Vetdraft domain in:
  - [ ] `src/content/projects/vetdraft.mdx` (`liveUrl`)
  - [ ] `src/pages/about/index.astro`

## RSS & Writing

- [ ] **Cap `/rss.xml` to the latest 20 posts** — Once the blog grows past ~40–50 posts (and aggregators like Inoreader/Feedly have cached `<content:encoded>` for existing posts), slice `sortedPosts.slice(0, 20)` in `src/pages/rss.xml.ts`.
- [ ] **Substack newsletter integration** — Sync Substack RSS issues into the blog or add a minimal, theme-matched newsletter signup CTA at the bottom of articles and on the home/writing pages.
- [ ] **Review automated Medium & audio workflows** — Check `.github/workflows/sync-medium.yml` and `.github/workflows/generate-audio.yml` to make sure scheduled runs and commit behavior match your workflow.
- [ ] **Switch AI post formatter to Gemini (with Groq fallback)** — Add `GEMINI_API_KEY` support to `scripts/format-post-ai.mjs` and `.github/workflows/sync-medium.yml` to avoid Groq's 7k–8k TPM limit and truncation on long posts, then restore loading `.agents/skills/blog-formatting/SKILL.md` directly as a single source of truth.
- [ ] **Switch Azure Speech voice to `en-US-EchoTurboMultilingualNeural` after trial credits** — Once the Azure free trial credits are used (after regenerating existing posts with `en-US-Andrew:DragonHDLatestNeural`), update the `AZURE_SPEECH_VOICE` GitHub secret to `en-US-EchoTurboMultilingualNeural` (already the default in `scripts/generate-audio.mjs`) and delete the ephemeral `.github/workflows/regenerate-all-audio.yml` workflow.

## Portfolio & Operations

- [ ] **Add CI check workflow** — Add a GitHub Action that runs `pnpm format:check`, `pnpm check`, and `pnpm build` on pushes and pull requests.
- [ ] **Optional `/now` or `/uses` page** — Add a minimal page sharing what you're currently building/learning or your tools and AI workflow setup.
