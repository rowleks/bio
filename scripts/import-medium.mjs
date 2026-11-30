import fs from 'node:fs/promises'
import path from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { normalizeTags } from '../src/lib/tags.ts'

const ROOT = process.cwd()
const BLOG_DIR = path.join(ROOT, 'src', 'content', 'blog')
const SITE_CONFIG_PATH = path.join(ROOT, 'src', 'config', 'site.ts')

const args = process.argv.slice(2)
const isDryRun = args.includes('--dry-run')
const isForce = args.includes('--force')
const usernameArg = args
  .find((arg) => arg.startsWith('--username='))
  ?.split('=')[1]
const exportDirArg = args
  .find((arg) => arg.startsWith('--from-export='))
  ?.split('=')
  .slice(1)
  .join('=')

function decodeEntities(str) {
  const named = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&mdash;': '—',
    '&ndash;': '–',
    '&hellip;': '…',
    '&lsquo;': '‘',
    '&rsquo;': '’',
    '&ldquo;': '“',
    '&rdquo;': '”',
  }
  return str
    .replace(
      /&(amp|lt|gt|quot|#39|apos|nbsp|mdash|ndash|hellip|lsquo|rsquo|ldquo|rdquo);/g,
      (m) => named[m] ?? m
    )
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
}

function escapeMdxProse(text) {
  // Preserve inline code spans while escaping MDX-unsafe characters in normal prose
  return text
    .split(/(`[^`]*`)/g)
    .map((segment, index) => {
      if (index % 2 === 1) return segment
      return segment
        .replace(/\{/g, '\\{')
        .replace(/\}/g, '\\}')
        .replace(/</g, '&lt;')
    })
    .join('')
}

function cleanMediumUrl(url) {
  try {
    const parsed = new URL(url)
    parsed.search = ''
    return parsed.toString()
  } catch {
    return url.trim()
  }
}

function slugify(text) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/, '')
}

function normalizeTitle(title) {
  return title
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function extractMediumId(url) {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '')
    const match = pathname.match(/-([a-f0-9]{10,12})$/i)
    return match ? match[1].toLowerCase() : null
  } catch {
    return null
  }
}

function estimateReadingTime(text) {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  const minutes = Math.max(2, Math.ceil(words / 220))
  return `${minutes} min read`
}

function inlineHtmlToMarkdown(html) {
  let out = html

  // Inline code first so we don't mangle characters inside it
  const codePlaceholders = []
  out = out.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => {
    const cleaned = decodeEntities(inner.replace(/<[^>]+>/g, ''))
    const tick = cleaned.includes('`') ? '``' : '`'
    const token = `__INLINE_CODE_${codePlaceholders.length}__`
    codePlaceholders.push(`${tick}${cleaned}${tick}`)
    return token
  })

  // Line breaks
  out = out.replace(/<br\s*\/?>/gi, '  \n')

  // Links
  out = out.replace(
    /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_, href, inner) => {
      const label = inlineHtmlToMarkdown(inner).trim()
      const cleanHref = decodeEntities(href).trim()
      if (!label) return cleanHref
      if (label === cleanHref) return `[${cleanHref}](${cleanHref})`
      return `[${label}](${cleanHref})`
    }
  )

  // Bold & italic (preserve outer spacing so adjacent words never glue together)
  out = out.replace(
    /<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi,
    (_, inner) => {
      const lead = /^\s/.test(inner) ? ' ' : ''
      const trail = /\s$/.test(inner) ? ' ' : ''
      const text = inlineHtmlToMarkdown(inner).replace(/\*\*/g, '').trim()
      return text ? `${lead}**${text}**${trail}` : ''
    }
  )
  out = out.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_, inner) => {
    const lead = /^\s/.test(inner) ? ' ' : ''
    const trail = /\s$/.test(inner) ? ' ' : ''
    const text = inlineHtmlToMarkdown(inner)
      .replace(/(?<!\*)\*(?!\*)/g, '')
      .trim()
    return text ? `${lead}*${text}*${trail}` : ''
  })

  // Strip any remaining inline tags
  out = out.replace(/<[^>]+>/g, '')
  out = decodeEntities(out)

  // Normalize non-breaking and hair spaces that Medium injects
  out = out.replace(/[\u00a0\u200a]/g, ' ')

  // Collapse excess whitespace while keeping intentional line breaks
  out = out
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim()

  // Escape MDX-unsafe tokens in prose, then restore inline code placeholders
  out = escapeMdxProse(out)
  codePlaceholders.forEach((snippet, i) => {
    out = out.replace(`__INLINE_CODE_${i}__`, snippet)
  })

  return out
}

function detectCodeLanguage(code) {
  const trimmed = code.trim()
  if (!trimmed) return ''
  const lines = trimmed.split('\n')
  const firstLine = lines[0].trim()

  // JSON (object or array with quoted keys/values)
  if (/^[\[{]/.test(trimmed) && /[\]}]$/.test(trimmed)) {
    try {
      JSON.parse(trimmed)
      return 'json'
    } catch {
      if (/"[a-zA-Z0-9_$-]+"\s*:/.test(trimmed)) return 'json'
    }
  }
  // Partial JSON object / payload snippets (e.g. "event": { ... })
  if (
    /^"?[a-zA-Z0-9_$-]+"?\s*:\s*[\[{]/.test(firstLine) &&
    trimmed.includes('}')
  ) {
    return 'json'
  }

  // Dockerfile
  if (
    /^(?:#.*\n)*\s*(?:FROM|WORKDIR|COPY|ADD|RUN|CMD|ENTRYPOINT|EXPOSE|ARG|ENV|USER|HEALTHCHECK)\s+/m.test(
      trimmed
    ) &&
    /(?:^|\n)\s*(?:FROM|WORKDIR|COPY|RUN|CMD|EXPOSE|ENTRYPOINT)\s+/.test(
      trimmed
    )
  ) {
    return 'dockerfile'
  }

  // Markdown with YAML frontmatter (e.g. agent config files like ---\ndescription: ...\n---)
  if (/^---\n[\s\S]+?\n---(?:\n|$)/.test(trimmed)) {
    return 'markdown'
  }

  // YAML (docker-compose, GitHub Actions, config files)
  if (
    /^(?:services|version|volumes|networks|environment|ports|depends_on|build|image|name|on|jobs|description|mode|model|tools|permission):/m.test(
      trimmed
    ) &&
    !/[;{}]/.test(trimmed)
  ) {
    return 'yaml'
  }

  // HTML / XML
  if (
    /^<(?:!DOCTYPE|html|head|body|div|section|form|script|link|meta)\b/i.test(
      firstLine
    )
  ) {
    return 'html'
  }

  // SQL
  if (
    /^(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE)\b/i.test(
      firstLine
    )
  ) {
    return 'sql'
  }

  // Bash / shell commands
  if (
    /^(?:\$\s*)?(?:docker(?:-compose)?|git|npm|npx|pnpm|yarn|curl|ssh(?:-keygen|-add)?|gh|cd|ls|mkdir|rm|cp|mv|cat|echo|export|chmod|brew|apt|sudo|node|python3?|pip|redis-cli|mongosh|psql|code)\b/.test(
      firstLine
    ) ||
    /^#!\s*\/bin\/(?:ba)?sh/.test(firstLine) ||
    /^>\s*(?:KEYS|GET|SET|DEL|EXPIRE|TTL|HGET|HSET)\b/.test(firstLine)
  ) {
    return 'bash'
  }

  // TypeScript
  if (
    /\b(?:interface|type)\s+[A-Z]\w*\s*(?:=|\{)/.test(trimmed) ||
    /:\s*(?:string|number|boolean|void|unknown|any|Promise<|Record<|Array<)/.test(
      trimmed
    ) ||
    /\bas\s+(?:const|string|number|unknown)\b/.test(trimmed)
  ) {
    return 'ts'
  }

  // JavaScript
  if (
    /\b(?:const|let|var)\s+[a-zA-Z_$][\w$]*\s*=/.test(trimmed) ||
    /\b(?:async\s+)?function\s+[a-zA-Z_$]/.test(trimmed) ||
    /\bclass\s+[A-Z]\w*(?:\s+extends\s+\w+)?\s*\{/.test(trimmed) ||
    /\b(?:import\s+[\s\S]+?\s+from\s+['"]|export\s+(?:default|const|function|class|async)|require\(['"])/.test(
      trimmed
    ) ||
    /\b(?:console\.(?:log|error|warn)|app\.(?:get|post|put|delete|use)|new\s+[A-Z]\w*\(|return\s+|this\.\w+|=>\s*\{?)/.test(
      trimmed
    )
  ) {
    return 'js'
  }

  // Python
  if (
    /^(?:def\s+\w+\(|class\s+\w+[:(]|from\s+\w+\s+import\s+|import\s+\w+$)/m.test(
      trimmed
    ) &&
    !/[;{}]/.test(trimmed)
  ) {
    return 'python'
  }

  // Plain .env / key=value config
  if (
    lines.every(
      (l) =>
        !l.trim() || l.trim().startsWith('#') || /^[A-Z0-9_]+=.*/.test(l.trim())
    ) &&
    lines.some((l) => /^[A-Z0-9_]+=.*/.test(l.trim()))
  ) {
    return 'dotenv'
  }

  return ''
}

function htmlToMdx(html) {
  if (!html) return ''

  let working = html.trim()

  // Remove Medium tracking pixels
  working = working.replace(
    /<img\b[^>]*src=["'][^"']*medium\.com\/_\/stat[^"']*["'][^>]*\/?>/gi,
    ''
  )

  // Extract fenced code blocks into placeholders so block processing won't touch them
  const blocks = []
  const stash = (md) => {
    const id = `\n\n__BLOCK_${blocks.length}__\n\n`
    blocks.push(md)
    return id
  }

  // <pre> blocks (Medium uses <pre> with <br> or <code>)
  working = working.replace(
    /<pre\b([^>]*)>([\s\S]*?)<\/pre>/gi,
    (_, attrs, inner) => {
      const langMatch = inner.match(
        /<code\b[^>]*class=["'][^"']*language-([a-z0-9_+-]+)[^"']*["']/i
      )
      const dataLangMatch = attrs.match(
        /data-code-block-lang=["']([a-z0-9_+-]+)["']/i
      )
      const raw = inner
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?code[^>]*>/gi, '')
        .replace(/<[^>]+>/g, '')
      const code = decodeEntities(raw)
        .replace(/[\u00a0\u200a]/g, ' ')
        .replace(/^\n+|\n+$/g, '')
      const dataLang = dataLangMatch?.[1]?.toLowerCase()
      const validDataLang =
        dataLang && !['none', 'plain', 'text'].includes(dataLang)
          ? dataLang
          : ''
      const lang = langMatch
        ? langMatch[1]
        : validDataLang || detectCodeLanguage(code)
      const fence = code.includes('```') ? '~~~~' : '```'
      return stash(`${fence}${lang}\n${code}\n${fence}`)
    }
  )

  // <figure> with <img> and optional <figcaption>
  working = working.replace(
    /<figure\b[^>]*>([\s\S]*?)<\/figure>/gi,
    (_, inner) => {
      const imgMatch = inner.match(/<img\b[^>]*>/i)
      if (!imgMatch) return ''
      const srcMatch = imgMatch[0].match(/src=["']([^"']+)["']/i)
      if (!srcMatch) return ''
      const src = decodeEntities(srcMatch[1])
      if (src.includes('medium.com/_/stat')) return ''
      const altMatch = imgMatch[0].match(/alt=["']([^"']*)["']/i)
      const captionMatch = inner.match(
        /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i
      )
      const caption = captionMatch
        ? inlineHtmlToMarkdown(captionMatch[1]).trim()
        : ''
      const alt = decodeEntities(altMatch?.[1] ?? '').trim() || caption
      const escapedAlt = alt.replace(/\[/g, '\\[').replace(/\]/g, '\\]')
      const md = caption
        ? `![${escapedAlt}](${src})\n\n*${caption}*`
        : `![${escapedAlt}](${src})`
      return stash(md)
    }
  )

  // Standalone <img>
  working = working.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcMatch = tag.match(/src=["']([^"']+)["']/i)
    if (!srcMatch) return ''
    const src = decodeEntities(srcMatch[1])
    if (src.includes('medium.com/_/stat')) return ''
    const altMatch = tag.match(/alt=["']([^"']*)["']/i)
    const alt = decodeEntities(altMatch?.[1] ?? '')
      .trim()
      .replace(/\[/g, '\\[')
      .replace(/\]/g, '\\]')
    return stash(`![${alt}](${src})`)
  })

  // Headings (shift h1/h2/h3 -> ##, h4 -> ### so article body fits cleanly under page <h1>)
  working = working.replace(
    /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi,
    (_, levelStr, inner) => {
      const text = inlineHtmlToMarkdown(inner).trim()
      if (!text) return ''
      const rawLevel = Number(levelStr)
      const level = rawLevel <= 3 ? 2 : Math.min(4, rawLevel - 1)
      return stash(`${'#'.repeat(level)} ${text}`)
    }
  )

  // Blockquotes
  working = working.replace(
    /<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi,
    (_, inner) => {
      const paragraphs = inner
        .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
        .replace(/<\/?p[^>]*>/gi, '')
      const text = inlineHtmlToMarkdown(paragraphs).trim()
      if (!text) return ''
      const quoted = text
        .split('\n')
        .map((line) => (line.trim() ? `> ${line}` : '>'))
        .join('\n')
      return stash(quoted)
    }
  )

  // Lists (ul / ol)
  working = working.replace(
    /<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (_, listType, inner) => {
      const items = []
      let idx = 1
      const liRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/gi
      let match
      while ((match = liRegex.exec(inner)) !== null) {
        const text = inlineHtmlToMarkdown(match[1]).trim()
        if (!text) continue
        const prefix = listType.toLowerCase() === 'ol' ? `${idx}. ` : '- '
        items.push(`${prefix}${text.replace(/\n/g, '\n  ')}`)
        idx += 1
      }
      return items.length > 0 ? stash(items.join('\n')) : ''
    }
  )

  // Horizontal rules
  working = working.replace(/<hr\s*\/?>/gi, () => stash('---'))

  // Paragraphs
  working = working.replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, (_, inner) => {
    const text = inlineHtmlToMarkdown(inner).trim()
    return text ? stash(text) : ''
  })

  // Strip any leftover wrapper tags (like <div>)
  working = working.replace(/<[^>]+>/g, '').trim()

  // Rehydrate blocks in order
  let result = working
  for (let i = 0; i < blocks.length; i += 1) {
    result = result.replace(`__BLOCK_${i}__`, blocks[i])
  }

  return result.replace(/\n{3,}/g, '\n\n').trim()
}

function cleanImportedBody(mdBody, title) {
  const blocks = mdBody.split(/\n{2,}/)
  const normTitle = normalizeTitle(title)
  const titleWords = new Set(
    normTitle.split(/[^a-z0-9]+/).filter((w) => w.length > 2)
  )

  // 1. Strip leading duplicate title heading (e.g. "## Everything You Need to Know..." or "## JavaScript Classes: ...")
  if (blocks.length > 1 && /^#{1,3}\s+/.test(blocks[0])) {
    const headingText = normalizeTitle(blocks[0].replace(/^#{1,3}\s+/, ''))
    const headingWords = headingText
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2)
    const overlap =
      headingWords.length > 0
        ? headingWords.filter((w) => titleWords.has(w)).length /
          headingWords.length
        : 0
    if (headingText === normTitle || overlap >= 0.5) {
      blocks.shift()
    }
  }

  // 2. Strip leading italic subtitle placed before the cover image or opening paragraph
  if (
    blocks.length > 1 &&
    /^\*[^*\n][^\n]*[^*\n]\*$/.test(blocks[0].trim()) &&
    !blocks[0].trim().startsWith('**')
  ) {
    blocks.shift()
  }

  let cleaned = blocks.join('\n\n').trim()

  // 3. Strip Medium publication footer ("... was originally published in ... on Medium, where people are continuing...")
  cleaned = cleaned.replace(
    /\n+(?:---\n+)?\[[^\]]+\]\([^)]+\)\s+was originally published in\s+\[[^\]]+\]\([^)]+\)\s+on Medium, where people are continuing the conversation by highlighting and responding to this story\.\s*$/i,
    ''
  )

  // 4. Strip publisher "Before you go" / "A message from our Founder" CTA sections (Stackademic / Plain English)
  cleaned = cleaned.replace(
    /\n+(?:---\n+)?#{2,4}\s+(?:Before you go|A message from our Founder)[\s\S]*$/i,
    ''
  )

  // Clean up any trailing horizontal rule left behind
  cleaned = cleaned.replace(/\n+---\s*$/, '')

  return cleaned.trim()
}

function isPaywalledSnippet(html, mdBody) {
  const plainWords = mdBody.trim().split(/\s+/).filter(Boolean).length
  const hasContinueLink =
    /continue reading on\s+.+»/i.test(mdBody) ||
    /medium-feed-link/i.test(html || '')
  return plainWords < 120 && hasContinueLink
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) return { rawFrontmatter: '', body: content, fields: {} }
  const rawFrontmatter = match[1]
  const body = match[2] ?? ''

  const getField = (key) => {
    const m = rawFrontmatter.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))
    if (!m) return undefined
    return m[1].trim().replace(/^['"]|['"]$/g, '')
  }

  return {
    rawFrontmatter,
    body,
    fields: {
      title: getField('title'),
      externalUrl: getField('externalUrl'),
      canonicalUrl: getField('canonicalUrl'),
      source: getField('source'),
    },
  }
}

function yamlString(str) {
  return JSON.stringify(str)
}

function formatIsoDate(date) {
  // Keep the real publish time-of-day so RSS readers don't fall back to
  // midnight UTC (which shows as 1 AM in WAT).
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

async function resolveMediumUsername() {
  if (usernameArg) return usernameArg.trim()
  try {
    const src = await fs.readFile(SITE_CONFIG_PATH, 'utf8')
    const match = src.match(/mediumUsername:\s*['"]([^'"]*)['"]/)
    if (match?.[1]) return match[1].trim()
  } catch {
    // ignore
  }
  return ''
}

async function loadExistingPosts() {
  const files = await fs.readdir(BLOG_DIR)
  const posts = []
  for (const file of files) {
    if (!file.endsWith('.mdx') && !file.endsWith('.md')) continue
    if (file.startsWith('_')) continue
    const fullPath = path.join(BLOG_DIR, file)
    const content = await fs.readFile(fullPath, 'utf8')
    const parsed = parseFrontmatter(content)
    posts.push({
      file,
      fullPath,
      ...parsed,
    })
  }
  return posts
}

async function loadExportItems(exportDir) {
  const postsDir =
    path.basename(exportDir).toLowerCase() === 'posts'
      ? exportDir
      : path.join(exportDir, 'posts')
  const entries = await fs.readdir(postsDir)
  const items = []

  for (const file of entries.sort()) {
    if (!file.endsWith('.html') || file.startsWith('draft_')) continue
    const html = await fs.readFile(path.join(postsDir, file), 'utf8')

    // Medium exports include comments/replies in posts/; real articles carry p-tags
    if (!/class=["'][^"']*p-tags[^"']*["']/i.test(html)) continue

    const titleRaw =
      html.match(/<h1[^>]*class=["']p-name["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1] ??
      ''
    const title = decodeEntities(titleRaw.replace(/<[^>]+>/g, '')).trim()
    const subtitleRaw =
      html.match(
        /<section[^>]*data-field=["']subtitle["'][^>]*>([\s\S]*?)<\/section>/i
      )?.[1] ?? ''
    const subtitle = decodeEntities(subtitleRaw.replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .trim()
    const rawHtml =
      html.match(
        /<section[^>]*data-field=["']body["'][^>]*>([\s\S]*?)<\/section>\s*<footer>/i
      )?.[1] ?? ''
    const canonicalMatch =
      html.match(
        /<a\b[^>]*href=["']([^"']+)["'][^>]*class=["'][^"']*p-canonical[^"']*["']/i
      ) ??
      html.match(
        /<a\b[^>]*class=["'][^"']*p-canonical[^"']*["'][^>]*href=["']([^"']+)["']/i
      )
    const link = canonicalMatch?.[1] ?? ''
    const pubDate =
      html.match(/<time\b[^>]*datetime=["']([^"']+)["']/i)?.[1] ?? ''

    const tagsBlock =
      html.match(/<p[^>]*class=["']p-tags["'][^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? ''
    const categories = []
    for (const m of tagsBlock.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
      const tag = decodeEntities(m[1].replace(/<[^>]+>/g, '')).trim()
      if (tag) categories.push(tag)
    }

    if (!title || !link || !rawHtml) continue
    items.push({ title, subtitle, link, pubDate, categories, rawHtml })
  }

  return items
}

async function processImportedItem(
  { title, subtitle = '', link, pubDate: rawPubDate, categories, rawHtml },
  existingPosts,
  stats
) {
  const cleanUrl = cleanMediumUrl(String(link))
  let mdBody = cleanImportedBody(htmlToMdx(rawHtml), title)

  // Strip leading plain subtitle paragraph if it duplicates the export subtitle
  if (subtitle) {
    const blocks = mdBody.split(/\n{2,}/)
    if (
      blocks.length > 1 &&
      normalizeTitle(blocks[0].replace(/[*_`]/g, '')) ===
        normalizeTitle(subtitle)
    ) {
      blocks.shift()
      mdBody = blocks.join('\n\n').trim()
    }
  }

  if (!mdBody || isPaywalledSnippet(rawHtml, mdBody)) {
    console.log(`[skip: snippet/paywalled] ${title}`)
    stats.paywalled += 1
    return
  }

  const readingTime = estimateReadingTime(mdBody)
  const pubDate = rawPubDate ? new Date(rawPubDate) : new Date()

  const itemMediumId = extractMediumId(cleanUrl)
  const normalizedItemTitle = normalizeTitle(title)

  const existing = existingPosts.find((p) => {
    const ext = p.fields.externalUrl ? cleanMediumUrl(p.fields.externalUrl) : ''
    const can = p.fields.canonicalUrl
      ? cleanMediumUrl(p.fields.canonicalUrl)
      : ''
    const sameUrl = ext === cleanUrl || can === cleanUrl
    const sameMediumId =
      Boolean(itemMediumId) &&
      ((ext && extractMediumId(ext) === itemMediumId) ||
        (can && extractMediumId(can) === itemMediumId))
    const sameTitle =
      Boolean(p.fields.title) &&
      normalizeTitle(p.fields.title) === normalizedItemTitle
    return sameUrl || sameMediumId || sameTitle
  })

  if (existing) {
    const hasBody = existing.body.trim().length > 0
    if (hasBody && !isForce) {
      console.log(`[skip: already local] ${existing.file}`)
      stats.skipped += 1
      return
    }

    // Update frontmatter in place: switch to source: 'local', replace externalUrl with canonicalUrl, update readingTime
    let fm = existing.rawFrontmatter
    if (/^source:/m.test(fm)) {
      fm = fm.replace(/^source:.*$/m, "source: 'local'")
    } else {
      fm += "\nsource: 'local'"
    }

    if (/^readingTime:/m.test(fm)) {
      fm = fm.replace(/^readingTime:.*$/m, `readingTime: '${readingTime}'`)
    } else {
      fm += `\nreadingTime: '${readingTime}'`
    }

    fm = fm.replace(/^externalUrl:.*\r?\n?/m, '').trimEnd()
    if (/^canonicalUrl:/m.test(fm)) {
      fm = fm.replace(/^canonicalUrl:.*$/m, `canonicalUrl: '${cleanUrl}'`)
    } else {
      fm += `\ncanonicalUrl: '${cleanUrl}'`
    }

    const nextContent = `---\n${fm}\n---\n\n${mdBody}\n`
    if (isDryRun) {
      console.log(`[dry-run update] ${existing.file} (${readingTime})`)
    } else {
      await fs.writeFile(existing.fullPath, nextContent, 'utf8')
      console.log(`[updated -> local] ${existing.file} (${readingTime})`)
    }
    stats.updated += 1
    return
  }

  // Create a brand-new local MDX file
  const finalTags = normalizeTags(categories.map(String))

  const firstPara =
    mdBody
      .split('\n\n')
      .find((block) => !block.startsWith('#') && !block.startsWith('![')) ??
    title
  const rawDesc = subtitle || firstPara
  const plainDesc = rawDesc
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const description =
    plainDesc.length > 165 ? `${plainDesc.slice(0, 162).trimEnd()}…` : plainDesc

  const filename = `${slugify(title)}.mdx`
  const targetPath = path.join(BLOG_DIR, filename)

  const frontmatter = [
    '---',
    `title: ${yamlString(title)}`,
    `description: ${yamlString(description)}`,
    `pubDate: ${formatIsoDate(pubDate)}`,
    `updatedDate: ${formatIsoDate(pubDate)}`,
    `tags: [${finalTags.map((t) => yamlString(t)).join(', ')}]`,
    `readingTime: ${yamlString(readingTime)}`,
    'featured: false',
    "source: 'local'",
    `canonicalUrl: ${yamlString(cleanUrl)}`,
    '---',
  ].join('\n')

  const nextContent = `${frontmatter}\n\n${mdBody}\n`
  if (isDryRun) {
    console.log(`[dry-run create] ${filename} (${readingTime})`)
  } else {
    await fs.writeFile(targetPath, nextContent, 'utf8')
    console.log(`[created local] ${filename} (${readingTime})`)
  }
  stats.created += 1
}

async function main() {
  const existingPosts = await loadExistingPosts()
  const stats = { updated: 0, created: 0, skipped: 0, paywalled: 0 }

  if (exportDirArg) {
    const resolvedDir = path.resolve(ROOT, exportDirArg)
    console.log(`Reading Medium export from: ${resolvedDir}`)
    const items = await loadExportItems(resolvedDir)
    console.log(
      `Found ${items.length} published article(s) in Medium export.\n`
    )

    for (const item of items) {
      await processImportedItem(item, existingPosts, stats)
    }
  } else {
    const username = await resolveMediumUsername()
    if (!username) {
      console.error(
        'No Medium username found. Set mediumUsername in src/config/site.ts or pass --username=<handle>.'
      )
      process.exit(1)
    }

    const feedUrl = `https://medium.com/feed/@${encodeURIComponent(username)}`
    console.log(`Fetching Medium RSS: ${feedUrl}`)

    const response = await fetch(feedUrl, {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    })
    if (!response.ok) {
      console.error(`Failed to fetch feed: HTTP ${response.status}`)
      process.exit(1)
    }

    const xml = await response.text()
    const parser = new XMLParser({ ignoreAttributes: false, trimValues: true })
    const parsed = parser.parse(xml)
    const rawItems = parsed?.rss?.channel?.item
    const items = Array.isArray(rawItems)
      ? rawItems
      : rawItems
        ? [rawItems]
        : []

    console.log(`Found ${items.length} item(s) in Medium RSS feed.\n`)

    for (const item of items) {
      if (!item?.title || !item?.link) continue
      const categories = Array.isArray(item.category)
        ? item.category
        : item.category
          ? [item.category]
          : []
      await processImportedItem(
        {
          title: decodeEntities(String(item.title)).trim(),
          link: String(item.link),
          pubDate: item.pubDate ? String(item.pubDate) : '',
          categories,
          rawHtml: item['content:encoded'] || item.description || '',
        },
        existingPosts,
        stats
      )
    }
  }

  console.log(
    `\nDone${isDryRun ? ' (dry run)' : ''}: ${stats.updated} updated, ${stats.created} created, ${stats.skipped} skipped, ${stats.paywalled} snippet/paywalled.`
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
