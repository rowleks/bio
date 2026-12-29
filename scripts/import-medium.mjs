import fs from 'node:fs/promises'
import path from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { siteConfig } from '../src/config/site.ts'
import { cleanMediumUrl, extractMediumId } from '../src/lib/medium.ts'
import { normalizeTags } from '../src/lib/tags.ts'
import { estimateReadingTime, normalizeTitle } from '../src/lib/utils.ts'

const ROOT = process.cwd()
const BLOG_DIR = path.join(ROOT, 'src', 'content', 'blog')
const ENV_PATH = path.join(ROOT, '.env')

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
      console.warn(`[import-medium] Could not read .env: ${err.message}`)
    }
  }
}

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
    .replace(/&#x([0-9a-f]+);/gi, (m, hex) => {
      const cp = parseInt(hex, 16)
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m
    })
    .replace(/&#(\d+);/g, (m, dec) => {
      const cp = parseInt(dec, 10)
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m
    })
    .replace(/\r\n?/g, '\n')
}

function normalizeCodeText(str) {
  return str
    .replace(/[\u00a0\u200a]/g, ' ')
    .replace(/\u200b/g, '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
}

function escapeProseSegment(segment) {
  return segment
    .replace(/(\\*)([{}])/g, (_, bs, ch) =>
      bs.length % 2 === 0 ? `${bs}\\${ch}` : `${bs}${ch}`
    )
    .replace(/</g, '&lt;')
    .replace(
      /^([ \t]*)(import|export)(?=\s*[*{'"]|\s*\/[/*]|\s+(?:default|const|let|var|function|async|class|type|interface)\b|\s+[\w$]+\s*(?:,[^\n;]*\bfrom\s*['"]|from\s*['"]))/gm,
      '$1`$2`'
    )
}

function escapeMdxProse(text) {
  // Preserve single-paragraph CommonMark inline code spans while escaping MDX-unsafe tokens in prose
  const normalized = text.replace(/\r\n?/g, '\n')
  const parts = []
  let proseStart = 0
  let i = 0

  while (i < normalized.length) {
    if (normalized[i] !== '`') {
      i += 1
      continue
    }

    let bs = 0
    while (i - 1 - bs >= 0 && normalized[i - 1 - bs] === '\\') bs += 1

    let openLen = 0
    while (normalized[i + openLen] === '`') openLen += 1

    if (bs % 2 === 1) {
      i += openLen
      continue
    }

    let j = i + openLen
    let closedEnd = -1
    while (j < normalized.length) {
      if (normalized[j] === '\n') {
        let k = j + 1
        while (
          k < normalized.length &&
          (normalized[k] === ' ' || normalized[k] === '\t')
        ) {
          k += 1
        }
        if (k < normalized.length && normalized[k] === '\n') {
          break
        }
        j += 1
        continue
      }
      if (normalized[j] === '`') {
        let closeLen = 0
        while (normalized[j + closeLen] === '`') closeLen += 1
        if (closeLen === openLen) {
          closedEnd = j + closeLen
          break
        }
        j += closeLen
        continue
      }
      j += 1
    }

    if (closedEnd !== -1) {
      parts.push(escapeProseSegment(normalized.slice(proseStart, i)))
      parts.push(normalized.slice(i, closedEnd))
      i = closedEnd
      proseStart = closedEnd
    } else {
      i += openLen
    }
  }

  parts.push(escapeProseSegment(normalized.slice(proseStart)))
  return parts.join('')
}

function sanitizeMarkdownUrl(
  rawUrl,
  allowedProtocols = ['http:', 'https:'],
  { allowRelative = false } = {}
) {
  const cleaned = decodeEntities(String(rawUrl ?? ''))
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
  if (!cleaned) return ''

  const encodeParensAndSpaces = (url) =>
    url
      .replace(/\s+/g, '%20')
      .replace(/\(/g, '%28')
      .replace(/\)/g, '%29')
      .replace(/</g, '%3C')
      .replace(/>/g, '%3E')
      .replace(/\{/g, '%7B')
      .replace(/\}/g, '%7D')

  if (
    allowRelative &&
    cleaned.startsWith('/') &&
    !/^\/[\/\\]/.test(cleaned) &&
    !cleaned.includes('\\')
  ) {
    return encodeParensAndSpaces(cleaned)
  }

  try {
    const parsed = new URL(cleaned)
    if (!allowedProtocols.includes(parsed.protocol)) return ''
    return encodeParensAndSpaces(parsed.toString())
  } catch {
    return ''
  }
}

function sanitizeImageAlt(alt) {
  return String(alt ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\\/g, '\\\\')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/</g, '&lt;')
}

const SLUG_MAX_LENGTH = 60
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions'
const SLUG_AI_MODELS = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-20b',
]
const TRAILING_STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'at',
  'be',
  'but',
  'by',
  'can',
  'every',
  'for',
  'from',
  'in',
  'is',
  'of',
  'on',
  'or',
  'should',
  'that',
  'the',
  'this',
  'to',
  'will',
  'with',
  'your',
])

function trimTrailingStopWords(slug) {
  const parts = slug.split('-').filter(Boolean)
  while (parts.length > 2 && TRAILING_STOP_WORDS.has(parts[parts.length - 1])) {
    parts.pop()
  }
  return parts.join('-')
}

function slugify(text, maxLength = SLUG_MAX_LENGTH) {
  const full = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  if (full.length <= maxLength) return full

  const sliced = full.slice(0, maxLength)
  const lastDash = sliced.lastIndexOf('-')
  const trimmed = (lastDash > 0 ? sliced.slice(0, lastDash) : sliced).replace(
    /-+$/,
    ''
  )
  return trimTrailingStopWords(trimmed)
}

function normalizeAndValidateAiSlug(raw, maxLength = SLUG_MAX_LENGTH) {
  if (typeof raw !== 'string') return null
  const firstLine = raw.trim().split(/\r?\n/)[0] ?? ''
  const cleaned = firstLine
    .replace(/^['"`]+|['"`]+$/g, '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  if (
    !cleaned ||
    cleaned.length < 3 ||
    cleaned.length > maxLength ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleaned)
  ) {
    return null
  }

  return trimTrailingStopWords(cleaned)
}

async function generateAiSlug({
  title,
  description,
  maxLength = SLUG_MAX_LENGTH,
}) {
  const apiKey = process.env.GROQ_API_KEY?.trim()
  if (!apiKey) {
    console.warn(
      `[slug] GROQ_API_KEY is not set; falling back to rule-based slugify for "${title}".`
    )
    return null
  }

  const configuredModel = process.env.GROQ_MODEL?.trim()
  const models = configuredModel
    ? [configuredModel, ...SLUG_AI_MODELS.filter((m) => m !== configuredModel)]
    : SLUG_AI_MODELS

  const systemPrompt = [
    'You generate concise, SEO-friendly URL slugs for blog posts.',
    `Rules:`,
    `- Output ONLY the slug (lowercase letters, numbers, and single hyphens). No quotes, no explanation, no extra text.`,
    `- Maximum ${maxLength} characters, ideally 3 to 6 words.`,
    '- Keep short, clear titles essentially verbatim (e.g. "Big O Notation" -> big-o-notation).',
    '- For long titles, drop filler words ("every engineer should know", "everything I learnt from", etc.) and summarize to the core topic without cutting off mid-phrase or ending on a stop word.',
  ].join('\n')

  const userPrompt = `Title: ${title}\nDescription: ${description || '(none)'}`

  for (const model of models) {
    try {
      const response = await fetch(GROQ_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_completion_tokens: 512,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(15_000),
      })

      if (!response.ok) {
        const errText = await response.text().catch(() => '')
        console.warn(
          `[slug] Model "${model}" failed (HTTP ${response.status}): ${errText.slice(0, 200)}`
        )
        continue
      }
      const data = await response.json()
      const choice = data?.choices?.[0]
      const content = choice?.message?.content
      const slug = normalizeAndValidateAiSlug(content, maxLength)
      if (slug) {
        console.log(`[slug] Generated "${slug}" via ${model}`)
        return slug
      }
      console.warn(
        `[slug] Model "${model}" returned unusable slug (finish_reason=${choice?.finish_reason ?? 'unknown'}, content=${JSON.stringify(content ?? '')}).`
      )
    } catch (err) {
      console.warn(
        `[slug] Model "${model}" request failed (${err?.message ?? err}).`
      )
    }
  }

  console.warn(
    `[slug] All AI slug models failed for "${title}"; falling back to rule-based slugify.`
  )
  return null
}

async function generateSmartSlug({
  title,
  description,
  maxLength = SLUG_MAX_LENGTH,
}) {
  const aiSlug = await generateAiSlug({ title, description, maxLength })
  if (aiSlug) return aiSlug
  return slugify(title, maxLength)
}

function inlineHtmlToMarkdown(html) {
  let out = String(html ?? '').replace(/\r\n?/g, '\n')

  // Inline code first so we don't mangle characters inside it
  const codePlaceholders = []
  out = out.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, inner) => {
    const cleaned = normalizeCodeText(
      decodeEntities(inner.replace(/<[^>]+>/g, ''))
    ).replace(/[\r\n]+/g, ' ')
    const maxTicks = (cleaned.match(/`+/g) ?? []).reduce(
      (m, r) => Math.max(m, r.length),
      0
    )
    const tick = '`'.repeat(maxTicks + 1)
    const padded =
      cleaned.startsWith('`') || cleaned.endsWith('`')
        ? ` ${cleaned} `
        : cleaned
    const token = `__INLINE_CODE_${codePlaceholders.length}__`
    codePlaceholders.push(`${tick}${padded}${tick}`)
    return token
  })

  // Line breaks
  out = out.replace(/<br\s*\/?>/gi, '  \n')

  // Links
  out = out.replace(
    /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_, href, inner) => {
      const label = inlineHtmlToMarkdown(inner).trim()
      const cleanHref = sanitizeMarkdownUrl(href, [
        'http:',
        'https:',
        'mailto:',
      ])
      if (!cleanHref) return label
      if (!label) return cleanHref
      const strippedLabel = label.replace(/^[_*]+|[_*]+$/g, '')
      if (strippedLabel === decodeEntities(href).trim()) {
        return `[${cleanHref}](${cleanHref})`
      }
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

  // Normalize non-breaking, hair, and zero-width spaces that Medium injects
  out = out.replace(/[\u00a0\u200a]/g, ' ').replace(/\u200b/g, '')

  // Collapse excess whitespace while keeping intentional line breaks
  out = out
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim()

  // Escape MDX-unsafe tokens in prose, then restore inline code placeholders in one pass
  out = escapeMdxProse(out)
  out = out.replace(
    /__INLINE_CODE_(\d+)__/g,
    (m, i) => codePlaceholders[Number(i)] ?? m
  )

  return out
}

function detectCodeLanguage(code) {
  const trimmed = code.trim()
  if (!trimmed) return 'text'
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
    /^\s*(?:FROM|WORKDIR|COPY|ADD|RUN|CMD|ENTRYPOINT|EXPOSE|ARG|ENV|USER|HEALTHCHECK)\s+/m.test(
      trimmed
    ) &&
    /(?:^|\n)\s*(?:FROM|WORKDIR|COPY|RUN|CMD|EXPOSE|ENTRYPOINT)\s+/.test(
      trimmed
    )
  ) {
    return 'dockerfile'
  }

  // SSH config
  if (
    /^Host\s+\S+/m.test(trimmed) &&
    /^\s+(?:HostName|User|IdentityFile|Port)\s+/im.test(trimmed)
  ) {
    return 'ssh-config'
  }

  // TOML
  if (
    /^\[[a-zA-Z0-9_.-]+\]\s*$/m.test(trimmed) &&
    /^[a-zA-Z0-9_.-]+\s*=\s*.+$/m.test(trimmed) &&
    !/[;{}]/.test(trimmed)
  ) {
    return 'toml'
  }

  // Protocol Buffers
  if (
    /^\s*syntax\s*=\s*["']proto[23]["'];/m.test(trimmed) ||
    (/^\s*(?:message|service|enum)\s+[A-Z]\w*\s*\{/m.test(trimmed) &&
      /=\s*\d+\s*;/m.test(trimmed))
  ) {
    return 'protobuf'
  }

  // Go
  if (
    /^\s*package\s+[a-z_]\w*\s*$/m.test(trimmed) ||
    (/^\s*func\s+(?:\([^)]+\)\s*)?\w+\s*\(/m.test(trimmed) &&
      (/\bfmt\./.test(trimmed) ||
        /\btype\s+\w+\s+struct\b/.test(trimmed) ||
        /:=/.test(trimmed))) ||
    /\btype\s+[A-Z]\w*\s+struct\s*\{/.test(trimmed)
  ) {
    return 'go'
  }

  // Markdown with YAML frontmatter or heading structure
  if (/^---\n[\s\S]+?\n---(?:\n|$)/.test(trimmed)) {
    return 'markdown'
  }

  // YAML (docker-compose, GitHub Actions, config files)
  if (
    /^(?:services|version|volumes|networks|environment|ports|depends_on|build|image|name|on|jobs|steps|uses|with|run|runs-on|description|mode|model|tools|permission|roles):/m.test(
      trimmed
    ) &&
    !/[;{}]/.test(trimmed.replace(/\$\{\{[\s\S]*?\}\}/g, ''))
  ) {
    return 'yaml'
  }

  // XML / HTML
  if (/^<\?xml\b/i.test(firstLine)) {
    return 'xml'
  }
  if (
    /^<(?:!DOCTYPE|html|head|body|div|section|form|script|link|meta)\b/i.test(
      firstLine
    )
  ) {
    return 'html'
  }

  // CSV (2+ non-empty rows with uniform comma-delimited columns)
  const nonEmptyLines = lines.map((l) => l.trim()).filter(Boolean)
  if (nonEmptyLines.length >= 2 && !/[;{}]/.test(trimmed)) {
    const commaCounts = nonEmptyLines.map((l) => (l.match(/,/g) ?? []).length)
    if (
      commaCounts[0] >= 1 &&
      commaCounts.every((c) => c === commaCounts[0]) &&
      /^[a-zA-Z0-9_ "'-]+(,[a-zA-Z0-9_ "'-]+)+$/.test(nonEmptyLines[0])
    ) {
      return 'csv'
    }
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
    /^(?:\$\s*)?(?:docker(?:-compose)?|git|npm|npx|pnpm|yarn|bun|corepack|curl|ssh(?:-keygen|-add)?|gh|wsl|dpkg|tar|nano|cd|ls|mkdir|rm|cp|mv|cat|echo|export|chmod|brew|apt|sudo|node|python3?|pip|redis-cli|mongosh|psql|code)\b/.test(
      firstLine
    ) ||
    /^#!\s*\/bin\/(?:ba)?sh/.test(firstLine) ||
    /^>\s*(?:KEYS|GET|SET|DEL|EXPIRE|TTL|HGET|HSET)\b/.test(firstLine)
  ) {
    return 'bash'
  }

  // C#
  if (
    /^\s*using\s+System(?:\.[\w.]+)?\s*;/m.test(trimmed) ||
    /^\s*namespace\s+[A-Z][\w.]*\s*[{;]/m.test(trimmed) ||
    /^\s*\[(?:Http(?:Get|Post|Put|Delete|Patch)|ApiController|Route|Authorize)\b/m.test(
      trimmed
    ) ||
    /\b(?:public|private|protected|internal)\s+(?:static\s+|async\s+|sealed\s+|abstract\s+|partial\s+)*(?:class|interface|struct|record|enum|decimal|Task(?:<[^>]+>)?|IActionResult|ActionResult|void)\b/.test(
      trimmed
    ) ||
    /\b(?:public|private|protected|internal)\s+[A-Z]\w*(?:<[^>]+>)?\s+[A-Z]\w*\s*\(/.test(
      trimmed
    ) ||
    /\bforeach\s*\(\s*(?:var|[A-Z]\w*|[a-z]+)\s+\w+\s+in\s+/.test(trimmed)
  ) {
    return 'csharp'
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
    /\b(?:const|let|var)\s+(?:[a-zA-Z_$][\w$]*|\[[^\]]+\]|\{[^}]+\})\s*=/.test(
      trimmed
    ) ||
    /\b(?:async\s+)?function\s+[a-zA-Z_$]/.test(trimmed) ||
    /\bclass\s+[A-Z]\w*(?:\s+extends\s+\w+)?\s*\{/.test(trimmed) ||
    /\b(?:import\s+[^;\n{}]+?\s+from\s+['"]|export\s+(?:default|const|function|class|async)|require\(['"])/.test(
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
    /^(?:def\s+\w+\(|class\s+\w+[:(]|from\s+\w+\s+import\s+|import\s+\w+$|@\w+\.)/m.test(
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

  return 'text'
}

function getExplicitPreLang(attrs, inner = '') {
  const classMatch = inner.match(
    /<code\b[^>]*class=["'][^"']*language-([a-z0-9_+-]+)[^"']*["']/i
  )
  if (classMatch?.[1]) return classMatch[1].toLowerCase()
  const dataMatch = attrs.match(/data-code-block-lang=["']([a-z0-9_+-]+)["']/i)
  const dataLang = dataMatch?.[1]?.toLowerCase() ?? ''
  return dataLang && !['none', 'plain', 'text'].includes(dataLang)
    ? dataLang
    : ''
}

function mergeAdjacentPreBlocks(html) {
  const preRegex = /<pre\b([^>]*)>([\s\S]*?)<\/pre>/gi
  const parts = []
  let lastIndex = 0
  let pending = null
  let match

  while ((match = preRegex.exec(html)) !== null) {
    const [, attrs, inner] = match
    const lang = getExplicitPreLang(attrs, inner)
    const gap = html.slice(lastIndex, match.index)

    if (pending && !/\S/.test(gap)) {
      const canMerge = !pending.lang || !lang || pending.lang === lang
      if (canMerge) {
        pending.inner += `<br><br>${inner}`
        if (!pending.lang && lang) {
          pending.attrs = attrs
          pending.lang = lang
        }
        lastIndex = preRegex.lastIndex
        continue
      }
    }

    if (pending) {
      parts.push(`<pre${pending.attrs}>${pending.inner}</pre>`)
    }
    parts.push(gap)
    pending = { attrs, inner, lang }
    lastIndex = preRegex.lastIndex
  }

  if (pending) {
    parts.push(`<pre${pending.attrs}>${pending.inner}</pre>`)
  }
  parts.push(html.slice(lastIndex))
  return parts.join('')
}

function htmlToMdx(html) {
  if (!html) return ''

  let working = html.trim()

  // Remove Medium tracking pixels
  working = working.replace(
    /<img\b[^>]*src=["'][^"']*medium\.com\/_\/stat[^"']*["'][^>]*\/?>/gi,
    ''
  )

  // Merge multi-paragraph <pre> blocks that Medium splits into consecutive elements
  working = mergeAdjacentPreBlocks(working)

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
      const explicitLang = getExplicitPreLang(attrs, inner)
      const raw = inner
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?code[^>]*>/gi, '')
        .replace(/<[^>]+>/g, '')
      const code = normalizeCodeText(decodeEntities(raw)).replace(
        /^\n+|\n+$/g,
        ''
      )
      const lang = explicitLang || detectCodeLanguage(code) || 'text'
      const backtickRuns = code.match(/`+/g) ?? []
      const maxBackticks = backtickRuns.reduce(
        (m, r) => Math.max(m, r.length),
        0
      )
      const fence = '`'.repeat(Math.max(3, maxBackticks + 1))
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
      const rawSrc = decodeEntities(srcMatch[1])
      if (rawSrc.includes('medium.com/_/stat')) return ''
      const src = sanitizeMarkdownUrl(rawSrc, ['http:', 'https:'], {
        allowRelative: true,
      })
      if (!src) return ''
      const altMatch = imgMatch[0].match(/alt=["']([^"']*)["']/i)
      const captionMatch = inner.match(
        /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i
      )
      const caption = captionMatch
        ? inlineHtmlToMarkdown(captionMatch[1])
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .trim()
        : ''
      const alt = sanitizeImageAlt(
        decodeEntities(altMatch?.[1] ?? '').trim() || caption
      )
      return stash(`![${alt}](${src})`)
    }
  )

  // Standalone <img>
  working = working.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcMatch = tag.match(/src=["']([^"']+)["']/i)
    if (!srcMatch) return ''
    const rawSrc = decodeEntities(srcMatch[1])
    if (rawSrc.includes('medium.com/_/stat')) return ''
    const src = sanitizeMarkdownUrl(rawSrc, ['http:', 'https:'], {
      allowRelative: true,
    })
    if (!src) return ''
    const altMatch = tag.match(/alt=["']([^"']*)["']/i)
    const alt = sanitizeImageAlt(decodeEntities(altMatch?.[1] ?? '').trim())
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

  // Convert any leftover non-placeholder inline HTML/text safely through inlineHtmlToMarkdown
  // while preserving blank-line separators between stashed blocks
  working = working
    .split(/(__BLOCK_\d+__)/g)
    .map((segment, index) => {
      if (index % 2 === 1) return `\n\n${segment}\n\n`
      const text = inlineHtmlToMarkdown(segment)
      return text ? `\n\n${text}\n\n` : '\n\n'
    })
    .join('')
    .trim()

  // Rehydrate blocks in one pass
  const result = working.replace(
    /__BLOCK_(\d+)__/g,
    (m, i) => blocks[Number(i)] ?? m
  )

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
  return (siteConfig.mediumUsername ?? '').trim()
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

function resolveUniqueFilename(baseSlug, mediumId, usedFilenames) {
  const candidates = [`${baseSlug}.mdx`]
  if (mediumId) {
    candidates.push(`${baseSlug}-${mediumId}.mdx`)
  }
  for (const candidate of candidates) {
    if (!usedFilenames.has(candidate)) {
      usedFilenames.add(candidate)
      return candidate
    }
  }
  let counter = 2
  while (usedFilenames.has(`${baseSlug}-${counter}.mdx`)) {
    counter += 1
  }
  const filename = `${baseSlug}-${counter}.mdx`
  usedFilenames.add(filename)
  return filename
}

function buildInternalLinkMap(existingPosts) {
  const byMediumId = new Map()
  const byUrl = new Map()

  for (const post of existingPosts) {
    const slug = post.file.replace(/\.(mdx|md)$/, '')
    const localHref = `/blog/${slug}`
    for (const rawUrl of [post.fields.canonicalUrl, post.fields.externalUrl]) {
      if (!rawUrl) continue
      const cleaned = cleanMediumUrl(rawUrl)
      if (!cleaned) continue
      byUrl.set(cleaned, localHref)
      const mediumId = extractMediumId(cleaned)
      if (mediumId) byMediumId.set(mediumId, localHref)
    }
  }

  return { byMediumId, byUrl }
}

function rewriteSelfLinks(mdBody, { byMediumId, byUrl }) {
  if (byMediumId.size === 0 && byUrl.size === 0) return mdBody

  // Rewrite Markdown links `[label](url)` (ignoring images `![alt](url)`)
  return mdBody.replace(
    /(?<!!)(\[[^\]]+\]\()([^)\s]+)(\))/g,
    (match, prefix, rawUrl, suffix) => {
      let hash = ''
      let urlWithoutHash = rawUrl
      const hashIdx = rawUrl.indexOf('#')
      if (hashIdx !== -1) {
        urlWithoutHash = rawUrl.slice(0, hashIdx)
        hash = rawUrl.slice(hashIdx)
      }

      const cleaned = cleanMediumUrl(urlWithoutHash)
      if (!cleaned) return match

      const mediumId = extractMediumId(cleaned)
      const target =
        (mediumId && byMediumId.get(mediumId)) || byUrl.get(cleaned)
      return target ? `${prefix}${target}${hash}${suffix}` : match
    }
  )
}

async function processImportedItem(
  { title, subtitle = '', link, pubDate: rawPubDate, categories, rawHtml },
  existingPosts,
  usedFilenames,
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

  mdBody = rewriteSelfLinks(mdBody, buildInternalLinkMap(existingPosts))

  const readingTime = estimateReadingTime(mdBody)
  const parsedPubDate = rawPubDate ? new Date(rawPubDate) : new Date()
  const pubDate = Number.isNaN(parsedPubDate.getTime())
    ? new Date()
    : parsedPubDate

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
      fm = fm.replace(/^source:.*$/m, () => "source: 'local'")
    } else {
      fm += "\nsource: 'local'"
    }

    if (/^readingTime:/m.test(fm)) {
      fm = fm.replace(
        /^readingTime:.*$/m,
        () => `readingTime: ${yamlString(readingTime)}`
      )
    } else {
      fm += `\nreadingTime: ${yamlString(readingTime)}`
    }

    fm = fm.replace(/^externalUrl:.*\r?\n?/m, '').trimEnd()
    if (/^canonicalUrl:/m.test(fm)) {
      fm = fm.replace(
        /^canonicalUrl:.*$/m,
        () => `canonicalUrl: ${yamlString(cleanUrl)}`
      )
    } else {
      fm += `\ncanonicalUrl: ${yamlString(cleanUrl)}`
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

  const baseSlug =
    (await generateSmartSlug({
      title,
      description,
      maxLength: SLUG_MAX_LENGTH,
    })) ||
    itemMediumId ||
    'imported-post'
  const filename = resolveUniqueFilename(baseSlug, itemMediumId, usedFilenames)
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
  existingPosts.push({
    file: filename,
    fullPath: targetPath,
    rawFrontmatter: frontmatter.slice(4, -4),
    body: mdBody,
    fields: {
      title,
      canonicalUrl: cleanUrl,
      source: 'local',
    },
  })
  stats.created += 1
}

async function main() {
  await loadEnvFile()

  const existingPosts = await loadExistingPosts()
  const usedFilenames = new Set(existingPosts.map((p) => p.file))
  const stats = { updated: 0, created: 0, skipped: 0, paywalled: 0 }

  if (exportDirArg) {
    const resolvedDir = path.resolve(ROOT, exportDirArg)
    console.log(`Reading Medium export from: ${resolvedDir}`)
    const items = await loadExportItems(resolvedDir)
    console.log(
      `Found ${items.length} published article(s) in Medium export.\n`
    )

    for (const item of items) {
      await processImportedItem(item, existingPosts, usedFilenames, stats)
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
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) {
      console.error(`Failed to fetch feed: HTTP ${response.status}`)
      process.exit(1)
    }

    const xml = await response.text()
    const parser = new XMLParser({ ignoreAttributes: true, trimValues: true })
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
        usedFilenames,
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
