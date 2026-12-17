import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { BLOG_TAGS } from '../src/lib/tags.ts'

const execFileAsync = promisify(execFile)

const ROOT = process.cwd()
const BLOG_DIR = path.join(ROOT, 'src', 'content', 'blog')
const ENV_PATH = path.join(ROOT, '.env')
const SKILL_PATH = path.join(
  ROOT,
  '.agents',
  'skills',
  'blog-formatting',
  'SKILL.md'
)

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions'
const DEFAULT_MODELS = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
]
const REQUEST_TIMEOUT_MS = 45_000
const RUN_BUDGET_MS = 5 * 60_000
const SEO_TITLE_MAX_LENGTH = 52
const DESCRIPTION_MAX_LENGTH = 200

const args = process.argv.slice(2)
const isDryRun = args.includes('--dry-run')
const isChangedOnly = args.includes('--changed')
const isVerbose = args.includes('--verbose')
const rawSlugArg = args.find((a) => a.startsWith('--slug='))
const slugArg =
  rawSlugArg === undefined
    ? undefined
    : rawSlugArg.slice('--slug='.length).trim()

if (
  rawSlugArg !== undefined &&
  (!slugArg || !/^[a-zA-Z0-9_-]+$/.test(slugArg))
) {
  console.error(
    'Invalid --slug value. Expected a non-empty slug matching [a-zA-Z0-9_-].'
  )
  process.exit(1)
}

if (isChangedOnly && slugArg) {
  console.error('Cannot combine --changed with --slug.')
  process.exit(1)
}

if (!isChangedOnly && !slugArg) {
  console.error(
    'Usage: node scripts/format-post-ai.mjs (--changed | --slug=<post-slug>) [--dry-run] [--verbose]'
  )
  process.exit(1)
}

async function loadEnvFile() {
  try {
    const raw = await fs.readFile(ENV_PATH, 'utf8')
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq === -1) continue
      const key = trimmed.slice(0, eq).trim()
      const value = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^['"]|['"]$/g, '')
      if (key && !(key in process.env)) {
        process.env[key] = value
      }
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      console.warn(`[format-post-ai] Could not read .env: ${err.message}`)
    }
  }
}

async function loadFormattingSkill() {
  try {
    const raw = await fs.readFile(SKILL_PATH, 'utf8')
    return raw
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '')
      .replace(/\n## 4\. Verification[\s\S]*$/m, '')
      .replace(/\[([^\]]+)\]\(file:\/\/\/[^)]+\)/g, '$1')
      .trim()
  } catch (err) {
    console.warn(
      `[format-post-ai] Could not load formatting skill at ${SKILL_PATH}: ${err.message}`
    )
    return ''
  }
}

function unquoteYamlScalar(raw) {
  const trimmed = raw.trim()
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      return JSON.parse(trimmed)
    } catch {
      return trimmed.slice(1, -1)
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'")
  }
  return trimmed
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) return { rawFrontmatter: '', body: content, fields: {} }

  const rawFrontmatter = match[1]
  const body = match[2]
  const fields = {}
  for (const line of rawFrontmatter.split(/\r?\n/)) {
    if (/^\s/.test(line)) continue
    const kv = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/)
    if (!kv) continue
    fields[kv[1]] = unquoteYamlScalar(kv[2])
  }
  return { rawFrontmatter, body, fields }
}

function upsertFrontmatterField(
  rawFrontmatter,
  key,
  serializedValue,
  afterKey = null
) {
  // Match key line plus any indented YAML continuation lines (e.g. multi-line arrays/scalars)
  const existingPattern = new RegExp(`^${key}:.*(?:\\r?\\n[ \\t]+.*)*$`, 'm')
  if (existingPattern.test(rawFrontmatter)) {
    return rawFrontmatter.replace(
      existingPattern,
      () => `${key}: ${serializedValue}`
    )
  }

  if (afterKey) {
    const afterPattern = new RegExp(
      `^${afterKey}:.*(?:\\r?\\n[ \\t]+.*)*$`,
      'm'
    )
    if (afterPattern.test(rawFrontmatter)) {
      return rawFrontmatter.replace(
        afterPattern,
        (match) => `${match}\n${key}: ${serializedValue}`
      )
    }
  }

  return `${rawFrontmatter.trimEnd()}\n${key}: ${serializedValue}`
}

function sanitizeTags(rawTags) {
  if (!Array.isArray(rawTags)) return []
  const valid = []
  const seen = new Set()

  for (const item of rawTags) {
    const candidate = String(item).trim().toLowerCase()
    const match = BLOG_TAGS.find((t) => t.toLowerCase() === candidate)
    if (match && !seen.has(match)) {
      seen.add(match)
      valid.push(match)
    }
    if (valid.length >= 3) break
  }

  return valid
}

async function getChangedBlogFiles() {
  const { stdout } = await execFileAsync(
    'git',
    ['status', '--porcelain', '--', 'src/content/blog/'],
    { cwd: ROOT }
  )

  const files = []
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue
    const status = line.slice(0, 2)
    if (status.includes('D')) continue

    let relPath = line.slice(3).trim()
    if (relPath.includes(' -> ')) {
      relPath = relPath.split(' -> ').pop().trim()
    }
    relPath = relPath.replace(/^"|"$/g, '')

    const subPath = path.relative('src/content/blog', relPath)
    if (!subPath || subPath.startsWith('..') || path.isAbsolute(subPath)) {
      continue
    }

    const base = path.basename(subPath)
    if (
      (base.endsWith('.mdx') || base.endsWith('.md')) &&
      !base.startsWith('_')
    ) {
      files.push(subPath)
    }
  }

  return [...new Set(files)].sort()
}

function normalizeCharacters(text) {
  return text.replace(/[\u202f\u00a0]/g, ' ').replace(/\u2011/g, '-')
}

function buildSystemPrompt(skillText, hasCodeBlocks) {
  const codeSection = hasCodeBlocks
    ? `5. Repo code-block & Shiki conventions:\n${skillText || '- Add title="path/to/file" on fenced code blocks belonging to a named file and remove top-of-block file-path comments.'}`
    : '5. Format inline filenames, CLI commands, and identifiers as inline code (`like_this`) where clearly helpful.'

  return `You are an expert technical editor formatting an imported Medium blog post for an Astro + MDX portfolio blog.

Your job is to clean up the post's structure, frontmatter metadata, and code formatting WITHOUT rewriting the author's voice or summarizing/omitting any content.

Return ONLY these two tagged sections and nothing else:

<metadata>
{
  "description": "1 concise sentence (120-160 characters) summarizing the article for SEO/RSS/cards; must NOT duplicate the title",
  "seoTitle": null,
  "tags": ["1 to 3 tags chosen STRICTLY from the allowed list below"]
}
</metadata>
<body_mdx>
The complete formatted MDX body goes here (raw Markdown/MDX, NOT JSON-escaped).
</body_mdx>

Note: "seoTitle" may be a shorter <=${SEO_TITLE_MAX_LENGTH} char string if the post title is longer than ${SEO_TITLE_MAX_LENGTH} chars, otherwise null.

Allowed tags (pick 1 to 3 most accurate):
${BLOG_TAGS.map((t) => `- ${t}`).join('\n')}

Formatting & cleanup rules:
1. Structure & whitespace:
   - Fix squashed paragraphs/headings/lists from Medium RSS so every paragraph, heading (##, ###), list, blockquote, and fenced code block is separated by a blank line.
   - Keep list items tight (no blank lines between items in the same list).
   - Remove any stray trailing code fences (like a lone \`\`\` at the end of the post) or leftover Medium RSS HTML artifacts.
2. Cover image & duplicate subtitle:
   - If the cover image has empty alt text \`![](url)\`, add concise descriptive alt text: \`![Descriptive alt text](url)\`.
   - If an italicized subtitle/deck immediately follows the cover image (e.g. \`*...*\` or \`_..._\`), REMOVE it from \`body_mdx\` and use it to inform \`description\` so the site's voice reader does not read the description twice.
3. Preserve content:
   - Keep all sections, examples, links, heading levels (do NOT change \`##\` to \`###\` or vice versa), and the author's exact wording intact. Do NOT reword sentences, truncate, or summarize the body.
   - Do NOT convert regular or italicized quoted sentences (e.g. \`*“...”*\`) into Markdown blockquotes (\`>\`); only use \`>\` when the input is already a blockquote.
   - Use standard ASCII spaces and hyphens—do NOT insert Unicode non-breaking spaces (\`\\u202f\`, \`\\u00a0\`) or non-breaking hyphens (\`\\u2011\`).
4. MDX safety:
   - Outside fenced code blocks and inline code, escape bare \`<\` before numbers/words (e.g. \`&lt;10ms\`) and bare \`{\` or \`}\` (\`\\{\`, \`\\}\`) so MDX compiles cleanly.
${codeSection}`
}

function createApiError(
  message,
  { status = null, retryAfterMs = 0, fatal = false } = {}
) {
  const err = new Error(message)
  err.status = status
  err.retryAfterMs = retryAfterMs
  err.fatal = fatal
  return err
}

function parseTaggedResponse(content) {
  const metaOpen = content.indexOf('<metadata>')
  const metaClose = content.indexOf('</metadata>', metaOpen + 10)
  const bodyOpen = content.indexOf('<body_mdx>', metaClose + 11)
  const bodyClose = content.lastIndexOf('</body_mdx>')

  if (
    metaOpen === -1 ||
    metaClose === -1 ||
    bodyOpen === -1 ||
    bodyClose <= bodyOpen
  ) {
    throw createApiError('Missing <metadata> or <body_mdx> section in response')
  }

  const rawMeta = content
    .slice(metaOpen + '<metadata>'.length, metaClose)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')

  const meta = JSON.parse(rawMeta)
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    throw createApiError('Invalid <metadata> JSON object in response')
  }

  const body = content.slice(bodyOpen + '<body_mdx>'.length, bodyClose)
  return {
    description: meta.description,
    seoTitle: meta.seoTitle,
    tags: meta.tags,
    body,
  }
}

async function callGroqModel({ apiKey, model, systemPrompt, userPrompt }) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const res = await fetch(GROQ_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_completion_tokens: 16384,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    })

    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      const retryAfterSec = Number.parseFloat(
        res.headers.get('retry-after') ?? ''
      )
      const retryAfterMs = Number.isFinite(retryAfterSec)
        ? Math.min(Math.max(retryAfterSec * 1000, 0), 15_000)
        : 0
      throw createApiError(`HTTP ${res.status}: ${errText.slice(0, 300)}`, {
        status: res.status,
        retryAfterMs,
        fatal: res.status === 401 || res.status === 403,
      })
    }

    const data = await res.json()
    const choice = data?.choices?.[0]
    if (choice?.finish_reason === 'length') {
      throw createApiError('Response truncated (finish_reason=length)', {
        status: 200,
      })
    }

    const content = choice?.message?.content
    if (!content || typeof content !== 'string') {
      throw createApiError('Empty completion content from Groq')
    }

    if (isVerbose) {
      console.log(
        `\n--- RAW GROQ RESPONSE (${model}) ---\n${content}\n--- END RAW GROQ RESPONSE ---\n`
      )
    }

    return parseTaggedResponse(content)
  } finally {
    clearTimeout(timer)
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function formatPostWithFallback({
  apiKey,
  activeModels,
  systemPrompt,
  title,
  body,
  deadlineMs,
}) {
  const userPrompt = `Post title: ${title}

Raw MDX body to format:
${body.trim()}`

  let lastError
  const snapshot = [...activeModels]

  for (let idx = 0; idx < snapshot.length; idx += 1) {
    if (Date.now() >= deadlineMs) {
      throw createApiError('Run time budget exceeded', { fatal: true })
    }

    const model = snapshot[idx]
    try {
      const result = await callGroqModel({
        apiKey,
        model,
        systemPrompt,
        userPrompt,
      })
      return { model, result }
    } catch (err) {
      lastError = err
      if (err.fatal) {
        throw err
      }
      if (err.status === 404) {
        const removeIdx = activeModels.indexOf(model)
        if (removeIdx !== -1) activeModels.splice(removeIdx, 1)
      }
      console.warn(
        `[format-post-ai] Model "${model}" failed (${err.message}); trying fallback...`
      )
      if (
        idx + 1 < snapshot.length &&
        (err.status === 429 || (err.status >= 500 && err.status < 600))
      ) {
        const waitMs = Math.min(err.retryAfterMs || 1500, 10_000)
        await sleep(waitMs)
      }
    }
  }

  throw lastError ?? new Error('All Groq models failed.')
}

async function main() {
  await loadEnvFile()

  const apiKey = process.env.GROQ_API_KEY?.trim()
  if (!apiKey) {
    console.warn(
      '[format-post-ai] GROQ_API_KEY is not set; skipping AI post formatting.'
    )
    return
  }

  let resolvedFiles = []
  if (slugArg) {
    for (const candidate of [`${slugArg}.mdx`, `${slugArg}.md`]) {
      const absCandidate = path.resolve(BLOG_DIR, candidate)
      if (!absCandidate.startsWith(BLOG_DIR + path.sep)) continue
      try {
        await fs.access(absCandidate)
        resolvedFiles.push(candidate)
        break
      } catch {
        // try next extension
      }
    }
    if (resolvedFiles.length === 0) {
      console.error(`No blog post matched --slug=${slugArg}.`)
      process.exit(1)
    }
  } else {
    resolvedFiles = await getChangedBlogFiles()
  }

  if (resolvedFiles.length === 0) {
    console.log('[format-post-ai] No changed blog posts to format.')
    return
  }

  const envModel = process.env.GROQ_MODEL?.trim()
  const activeModels = envModel
    ? [envModel, ...DEFAULT_MODELS.filter((m) => m !== envModel)]
    : [...DEFAULT_MODELS]

  const skillText = await loadFormattingSkill()
  const deadlineMs = Date.now() + RUN_BUDGET_MS

  let formattedCount = 0
  for (const file of resolvedFiles) {
    if (Date.now() >= deadlineMs || activeModels.length === 0) {
      console.warn(
        '[format-post-ai] Stopping remaining posts (time budget reached or no models left).'
      )
      break
    }

    const fullPath = path.join(BLOG_DIR, file)
    const raw = await fs.readFile(fullPath, 'utf8')
    const { rawFrontmatter, body, fields } = parseFrontmatter(raw)

    if (!rawFrontmatter || !body.trim()) {
      console.log(`[skip] ${file} (missing frontmatter or empty body)`)
      continue
    }

    if (/^true$/i.test(fields.draft ?? '')) {
      console.log(`[skip: draft] ${file}`)
      continue
    }

    const title = fields.title ?? file.replace(/\.(mdx|md)$/, '')
    const hasCodeBlocks = /^[ \t]*(?:`{3,}|~{3,})/m.test(body)
    const systemPrompt = buildSystemPrompt(skillText, hasCodeBlocks)

    console.log(`[format-post-ai] Formatting ${file}...`)

    try {
      const { model, result } = await formatPostWithFallback({
        apiKey,
        activeModels,
        systemPrompt,
        title,
        body,
        deadlineMs,
      })

      const nextBody =
        typeof result?.body === 'string'
          ? normalizeCharacters(result.body.trim())
          : ''

      if (!nextBody || nextBody.length < body.trim().length * 0.6) {
        console.warn(
          `[format-post-ai] Rejected output for ${file} from ${model} (body missing or too short). Keeping original.`
        )
        continue
      }

      let nextFrontmatter = rawFrontmatter

      const nextDesc =
        typeof result?.description === 'string'
          ? normalizeCharacters(result.description)
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, DESCRIPTION_MAX_LENGTH)
          : ''
      if (nextDesc && nextDesc.toLowerCase() !== title.toLowerCase()) {
        nextFrontmatter = upsertFrontmatterField(
          nextFrontmatter,
          'description',
          JSON.stringify(nextDesc)
        )
      }

      const nextSeoTitle =
        typeof result?.seoTitle === 'string'
          ? normalizeCharacters(result.seoTitle).replace(/\s+/g, ' ').trim()
          : ''
      if (
        nextSeoTitle &&
        title.length > SEO_TITLE_MAX_LENGTH &&
        nextSeoTitle.length <= SEO_TITLE_MAX_LENGTH &&
        nextSeoTitle.length < title.length
      ) {
        nextFrontmatter = upsertFrontmatterField(
          nextFrontmatter,
          'seoTitle',
          JSON.stringify(nextSeoTitle),
          'title'
        )
      }

      const nextTags = sanitizeTags(result?.tags)
      if (nextTags.length > 0) {
        nextFrontmatter = upsertFrontmatterField(
          nextFrontmatter,
          'tags',
          JSON.stringify(nextTags)
        )
      }

      if (isDryRun) {
        console.log(
          `[dry-run] ${file} (${model}) -> tags=${JSON.stringify(nextTags)}, description="${nextDesc.slice(0, 80)}..."`
        )
        formattedCount += 1
        continue
      }

      const nextContent = `---\n${nextFrontmatter.trimEnd()}\n---\n\n${nextBody}\n`
      await fs.writeFile(fullPath, nextContent, 'utf8')
      console.log(
        `[format-post-ai] Updated ${file} via ${model} (tags: ${nextTags.join(', ') || 'unchanged'})`
      )
      formattedCount += 1
    } catch (err) {
      if (err.fatal) {
        console.warn(
          `[format-post-ai] Aborting remaining posts (${err.message}). Keeping original.`
        )
        break
      }
      console.warn(
        `[format-post-ai] Failed to format ${file}: ${err.message}. Keeping original.`
      )
    }
  }

  console.log(
    `[format-post-ai] Done${isDryRun ? ' (dry run)' : ''}: ${formattedCount} post(s) processed.`
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
