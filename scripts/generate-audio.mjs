import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'

const execFileAsync = promisify(execFile)

const ROOT = process.cwd()
const BLOG_DIR = path.join(ROOT, 'src', 'content', 'blog')
const ENV_PATH = path.join(ROOT, '.env')
const LOCAL_AUDIO_DIR = path.join(ROOT, 'public', 'audio')

const DEFAULT_VOICE = 'en-US-AndrewNeural'
const MAX_CHUNK_CHARS = 2400
const CHUNK_CONCURRENCY = 3
const FFMPEG_TIMEOUT_MS = 120_000

const args = process.argv.slice(2)
const isDryRun = args.includes('--dry-run')
const isForce = args.includes('--force')
const isLocalOnly = args.includes('--local-only')
const shouldCleanR2 = args.includes('--clean-r2')

const rawSlugArg = args.find((a) => a.startsWith('--slug='))
const slugArg =
  rawSlugArg === undefined
    ? undefined
    : rawSlugArg.slice('--slug='.length).trim()
if (rawSlugArg !== undefined && !slugArg) {
  console.error('Invalid --slug value. Expected a non-empty post slug.')
  process.exit(1)
}

const limitArg = args
  .find((a) => a.startsWith('--limit='))
  ?.slice('--limit='.length)
const limit = limitArg === undefined ? null : Number.parseInt(limitArg, 10)
if (limit !== null && (!Number.isInteger(limit) || limit <= 0)) {
  console.error(
    `Invalid --limit value "${limitArg}". Expected a positive integer.`
  )
  process.exit(1)
}

if (shouldCleanR2 && (slugArg !== undefined || limit !== null)) {
  console.error(
    'Cannot combine --clean-r2 with --slug or --limit because --clean-r2 deletes all R2 audio under blog/.'
  )
  process.exit(1)
}

const rawVoiceArg = args.find((a) => a.startsWith('--voice='))
const voiceArg =
  rawVoiceArg === undefined
    ? DEFAULT_VOICE
    : rawVoiceArg.slice('--voice='.length).trim()
if (rawVoiceArg !== undefined && !voiceArg) {
  console.error('Invalid --voice value. Expected a non-empty Edge TTS voice.')
  process.exit(1)
}

const LANG_LABELS = {
  js: 'JavaScript',
  javascript: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  mts: 'TypeScript',
  cts: 'TypeScript',
  jsx: 'React',
  tsx: 'TypeScript React',
  astro: 'Astro',
  vue: 'Vue',
  svelte: 'Svelte',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  sass: 'Sass',
  less: 'Less',
  bash: 'terminal',
  sh: 'terminal',
  shell: 'terminal',
  zsh: 'terminal',
  fish: 'terminal',
  console: 'terminal',
  terminal: 'terminal',
  powershell: 'PowerShell',
  ps1: 'PowerShell',
  pwsh: 'PowerShell',
  bat: 'batch script',
  batch: 'batch script',
  cmd: 'batch script',
  dockerfile: 'Dockerfile',
  docker: 'Dockerfile',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  ini: 'config',
  conf: 'config',
  cfg: 'config',
  properties: 'config',
  json: 'JSON',
  jsonc: 'JSON',
  json5: 'JSON',
  csv: 'CSV',
  tsv: 'TSV',
  xml: 'XML',
  svg: 'SVG',
  protobuf: 'Protocol Buffers',
  proto: 'Protocol Buffers',
  graphql: 'GraphQL',
  gql: 'GraphQL',
  sql: 'SQL',
  postgres: 'SQL',
  postgresql: 'SQL',
  mysql: 'SQL',
  sqlite: 'SQL',
  prisma: 'Prisma schema',
  python: 'Python',
  py: 'Python',
  go: 'Go',
  golang: 'Go',
  rust: 'Rust',
  rs: 'Rust',
  java: 'Java',
  kotlin: 'Kotlin',
  kt: 'Kotlin',
  kts: 'Kotlin',
  swift: 'Swift',
  c: 'C',
  cpp: 'C++',
  'c++': 'C++',
  cc: 'C++',
  cxx: 'C++',
  csharp: 'C sharp',
  cs: 'C sharp',
  'c#': 'C sharp',
  php: 'PHP',
  ruby: 'Ruby',
  rb: 'Ruby',
  dart: 'Dart',
  scala: 'Scala',
  elixir: 'Elixir',
  ex: 'Elixir',
  exs: 'Elixir',
  lua: 'Lua',
  r: 'R',
  perl: 'Perl',
  pl: 'Perl',
  haskell: 'Haskell',
  hs: 'Haskell',
  clojure: 'Clojure',
  clj: 'Clojure',
  zig: 'Zig',
  terraform: 'Terraform',
  tf: 'Terraform',
  hcl: 'Terraform',
  nginx: 'Nginx config',
  apache: 'Apache config',
  makefile: 'Makefile',
  make: 'Makefile',
  cmake: 'CMake',
  diff: 'diff',
  patch: 'diff',
  http: 'HTTP request',
  rest: 'HTTP request',
  regex: 'regular expression',
  regexp: 'regular expression',
  latex: 'LaTeX',
  tex: 'LaTeX',
  mermaid: 'Mermaid diagram',
  markdown: 'Markdown',
  md: 'Markdown',
  mdx: 'MDX',
  dotenv: 'environment config',
  env: 'environment config',
  'ssh-config': 'SSH config',
}

const CODE_CUE_SOURCE = 'Read the [^\\n.]+? in the article\\.'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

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
  } catch {
    // .env is optional if environment variables are already set
  }
}

function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) return { rawFrontmatter: '', body: content, fields: {} }
  const rawFrontmatter = match[1]
  const body = match[2] ?? ''

  const getField = (key) => {
    const m = rawFrontmatter.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))
    if (!m) return undefined
    const raw = m[1].trim()
    if (
      (raw.startsWith("'") && raw.endsWith("'")) ||
      (raw.startsWith('"') && raw.endsWith('"'))
    ) {
      return raw.slice(1, -1)
    }
    return raw.replace(/\s+#.*$/, '').trim()
  }

  return {
    rawFrontmatter,
    body,
    fields: {
      title: getField('title'),
      audioUrl: getField('audioUrl'),
      draft: /^true$/i.test(getField('draft') ?? ''),
    },
  }
}

function codeBlockCue(lang) {
  const key = (lang || '').trim().toLowerCase()
  const label = LANG_LABELS[key]
  if (!label) {
    return 'Read the code block in the article.'
  }
  if (label === 'terminal') {
    return 'Read the terminal commands in the article.'
  }
  return `Read the ${label} code block in the article.`
}

function mdxToSpeechScript(title, mdxBody) {
  let text = mdxBody

  // Replace fenced code blocks (3+ backticks or tildes, optional info metadata) with a natural spoken cue
  text = text.replace(
    /^(`{3,}|~{3,})([a-zA-Z0-9_+-]*)[^\r\n]*\r?\n[\s\S]*?^\1\s*$/gm,
    (_, _fence, lang) => `\n\n${codeBlockCue(lang)}\n\n`
  )

  // Collapse back-to-back code block cues if two snippets were adjacent
  text = text.replace(
    new RegExp(
      `(${CODE_CUE_SOURCE})(?:[^\\S\\n]*\\n+\\s*${CODE_CUE_SOURCE})+`,
      'g'
    ),
    '$1'
  )

  // Remove JSX / HTML imports (single-line or braced multiline) and tags that shouldn't be spoken
  text = text.replace(
    /^import\s+(?:(?:\{[^}]*\}|[^\r\n]*?)\s+from\s+['"][^'"\r\n]+['"]|['"][^'"\r\n]+['"]);?\s*$/gm,
    ''
  )
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, '') // images
  text = text.replace(/<[^>]+>/g, ' ')

  // Convert links [label](url) -> label (or spoken cue when label is a raw URL); replace bare URLs
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, (_, label) =>
    /^https?:\/\//i.test(label.trim()) ? 'the external link' : label
  )
  text = text.replace(
    /https?:\/\/\S+?([.,;:!?])?(?=\s|$)/g,
    (_, punct) => `the external link${punct ?? ''}`
  )

  // Turn headings into clean spoken sentences with a natural pause
  text = text.replace(/^#{1,6}\s+(.+)$/gm, (_, heading) => {
    const clean = heading.trim()
    return /[.!?]$/.test(clean) ? `\n${clean}\n` : `\n${clean}.\n`
  })

  // Strip horizontal rules, blockquote markers, list bullets, and markdown emphasis
  text = text.replace(/^[-*_]{3,}\s*$/gm, '')
  text = text.replace(/^>\s?/gm, '')
  text = text.replace(/^\s*[-*+]\s+/gm, '')
  text = text.replace(/^\s*\d+\.\s+/gm, '')
  text = text.replace(/``([^`]+)``/g, '$1')
  text = text.replace(/`([^`]+)`/g, '$1')
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1')
  text = text.replace(/\*([^*]+)\*/g, '$1')
  text = text.replace(/(?<![a-zA-Z0-9])_([^_]+)_(?![a-zA-Z0-9])/g, '$1')
  text = text.replace(/\\([{}[\]()\\*_#+-])/g, '$1')

  // Normalize symbols for cleaner pronunciation and valid Edge TTS SSML
  text = text
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, ', ')
    .replace(/&ndash;/g, ', ')
    .replace(/&hellip;/g, '...')
    .replace(/&lt;/g, ' less than ')
    .replace(/&gt;/g, ' greater than ')
    .replace(/&amp;/g, ' and ')
    .replace(/&/g, ' and ')
    .replace(/[<>]/g, ' ')
    .replace(/\s*×\s*/g, ' times ')
    .replace(/\s*→\s*/g, ' to ')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/[\u00a0\u200a\u200b]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  const cleanTitle = title
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, ' and ')
    .replace(/&/g, ' and ')
    .replace(/[<>]/g, ' ')
    .trim()
    .replace(/[.!?]+$/, '')
  return `${cleanTitle}.\n\n${text}`
}

function splitOversizedSegment(segment, maxChars) {
  const words = segment.trim().split(/\s+/)
  const parts = []
  let acc = ''
  for (const word of words) {
    if (acc && acc.length + 1 + word.length > maxChars) {
      parts.push(acc)
      acc = word
    } else {
      acc = acc ? `${acc} ${word}` : word
    }
  }
  if (acc) parts.push(acc)
  return parts
}

function splitIntoChunks(text, maxChars = MAX_CHUNK_CHARS) {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)

  const chunks = []
  let current = ''

  const pushCurrent = () => {
    if (current.trim()) chunks.push(current.trim())
    current = ''
  }

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      pushCurrent()
      const sentences = para.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [para]
      for (const sentence of sentences) {
        const trimmedSentence = sentence.trim()
        if (!trimmedSentence) continue
        if (trimmedSentence.length > maxChars) {
          pushCurrent()
          for (const piece of splitOversizedSegment(
            trimmedSentence,
            maxChars
          )) {
            chunks.push(piece)
          }
          continue
        }
        if ((current + ' ' + trimmedSentence).length > maxChars) {
          pushCurrent()
        }
        current = current ? `${current} ${trimmedSentence}` : trimmedSentence
      }
      pushCurrent()
      continue
    }

    if ((current + '\n\n' + para).length > maxChars) {
      pushCurrent()
    }
    current = current ? `${current}\n\n${para}` : para
  }

  pushCurrent()
  return chunks
}

async function synthesizeChunkOnce(text, voice) {
  const tts = new MsEdgeTTS()
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
    const { audioStream } = tts.toStream(text)

    const buffers = []
    for await (const chunk of audioStream) {
      buffers.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    return Buffer.concat(buffers)
  } finally {
    try {
      tts.close()
    } catch {
      // ignore close errors
    }
  }
}

async function synthesizeChunk(text, voice, maxAttempts = 4) {
  let lastError
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await synthesizeChunkOnce(text, voice)
    } catch (err) {
      lastError = err
      if (attempt < maxAttempts) {
        await sleep(1500 * attempt)
      }
    }
  }
  throw lastError
}

async function synthesizeArticleMp3(script, voice) {
  const chunks = splitIntoChunks(script)
  const results = new Array(chunks.length)
  let completed = 0
  let cursor = 0

  async function worker() {
    while (cursor < chunks.length) {
      const idx = cursor
      cursor += 1
      results[idx] = await synthesizeChunk(chunks[idx], voice)
      completed += 1
      process.stdout.write(
        `  synthesized ${completed}/${chunks.length} chunks...\r`
      )
    }
  }

  const workers = Array.from(
    { length: Math.min(CHUNK_CONCURRENCY, chunks.length) },
    () => worker()
  )
  await Promise.all(workers)
  process.stdout.write(' '.repeat(45) + '\r')
  return Buffer.concat(results)
}

function formatDurationSeconds(totalSeconds) {
  const safe = Math.max(1, Math.round(totalSeconds))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

async function encodeToWebmOpus(mp3Buffer, slug) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bio-audio-'))
  const inPath = path.join(tmpDir, `${slug}.mp3`)
  const outPath = path.join(tmpDir, `${slug}.webm`)

  try {
    await fs.writeFile(inPath, mp3Buffer)

    // Opus 24 kbps mono VBR (voip) — crisp spoken voice at ~half the size of 48k MP3
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-i',
        inPath,
        '-vn',
        '-c:a',
        'libopus',
        '-b:a',
        '24k',
        '-vbr',
        'on',
        '-application',
        'voip',
        '-ac',
        '1',
        '-ar',
        '24000',
        outPath,
      ],
      { timeout: FFMPEG_TIMEOUT_MS }
    )

    let durationSeconds = (mp3Buffer.length * 8) / 48_000
    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        [
          '-v',
          'error',
          '-show_entries',
          'format=duration',
          '-of',
          'default=noprint_wrappers=1:nokey=1',
          outPath,
        ],
        { timeout: FFMPEG_TIMEOUT_MS }
      )
      const parsed = Number.parseFloat(stdout.trim())
      if (Number.isFinite(parsed) && parsed > 0) {
        durationSeconds = parsed
      }
    } catch {
      // fall back to bitrate estimate if ffprobe is unavailable
    }

    const webmBuffer = await fs.readFile(outPath)
    return {
      buffer: webmBuffer,
      duration: formatDurationSeconds(durationSeconds),
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
}

function createR2Client() {
  const rawAccountOrEndpoint = process.env.R2_ACCOUNT_ID?.trim()
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim()
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim()
  const bucket = process.env.R2_BUCKET?.trim()
  const publicUrl = process.env.R2_PUBLIC_URL?.trim().replace(/\/+$/, '')

  if (
    !rawAccountOrEndpoint ||
    !accessKeyId ||
    !secretAccessKey ||
    !bucket ||
    !publicUrl
  ) {
    return null
  }

  let endpoint
  if (/^https?:\/\//i.test(rawAccountOrEndpoint)) {
    const parsed = new URL(rawAccountOrEndpoint)
    if (parsed.protocol !== 'https:') {
      throw new Error(
        `Refusing insecure R2 endpoint protocol "${parsed.protocol}". Expected https://.`
      )
    }
    endpoint = parsed.origin
  } else {
    if (/[@#?\s]/.test(rawAccountOrEndpoint)) {
      throw new Error('Invalid R2_ACCOUNT_ID format.')
    }
    const host = rawAccountOrEndpoint.includes('.r2.cloudflarestorage.com')
      ? rawAccountOrEndpoint.replace(/\/.*$/, '')
      : `${rawAccountOrEndpoint}.r2.cloudflarestorage.com`
    endpoint = new URL(`https://${host}`).origin
  }

  const client = new S3Client({
    region: 'auto',
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  })

  return { client, bucket, publicUrl }
}

async function cleanR2Prefix(r2, prefix = 'blog/') {
  let continuationToken
  let deletedTotal = 0

  do {
    const listRes = await r2.client.send(
      new ListObjectsV2Command({
        Bucket: r2.bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      })
    )
    const keys = (listRes.Contents ?? [])
      .map((obj) => obj.Key)
      .filter((k) => Boolean(k))

    if (keys.length > 0) {
      const deleteRes = await r2.client.send(
        new DeleteObjectsCommand({
          Bucket: r2.bucket,
          Delete: { Objects: keys.map((Key) => ({ Key })) },
        })
      )
      const failedKeys = new Set(
        (deleteRes.Errors ?? []).map((e) => e.Key).filter(Boolean)
      )
      if (failedKeys.size > 0) {
        console.error(
          `Failed to delete ${failedKeys.size} object(s) from R2:`,
          deleteRes.Errors
        )
      }
      for (const k of keys) {
        if (!failedKeys.has(k)) {
          deletedTotal += 1
          console.log(`[deleted from R2] ${k}`)
        }
      }
    }

    continuationToken = listRes.IsTruncated
      ? listRes.NextContinuationToken
      : undefined
  } while (continuationToken)

  console.log(
    `Cleared ${deletedTotal} existing object(s) from R2 (${prefix}).\n`
  )
}

function updateFrontmatterAudio(rawFrontmatter, audioUrl, audioDuration) {
  let fm = rawFrontmatter.trimEnd()
  const serializedUrl = JSON.stringify(audioUrl)
  const serializedDuration = JSON.stringify(audioDuration)

  if (/^audioUrl:/m.test(fm)) {
    fm = fm.replace(/^audioUrl:.*$/m, () => `audioUrl: ${serializedUrl}`)
  } else {
    fm += `\naudioUrl: ${serializedUrl}`
  }

  if (/^audioDuration:/m.test(fm)) {
    fm = fm.replace(
      /^audioDuration:.*$/m,
      () => `audioDuration: ${serializedDuration}`
    )
  } else {
    fm += `\naudioDuration: ${serializedDuration}`
  }

  return fm
}

async function main() {
  await loadEnvFile()

  const r2 = isLocalOnly ? null : createR2Client()
  if (!isDryRun && !isLocalOnly && !r2) {
    console.error(
      'Missing Cloudflare R2 environment variables in .env.\n' +
        'Required: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL\n' +
        'Tip: copy .env.example to .env, or pass --dry-run / --local-only to test locally.'
    )
    process.exit(1)
  }

  if (shouldCleanR2 && r2 && !isDryRun) {
    await cleanR2Prefix(r2, 'blog/')
  }

  if (isLocalOnly && !isDryRun) {
    await fs.mkdir(LOCAL_AUDIO_DIR, { recursive: true })
  }

  const files = (await fs.readdir(BLOG_DIR))
    .filter(
      (f) => (f.endsWith('.mdx') || f.endsWith('.md')) && !f.startsWith('_')
    )
    .sort()

  const targetFiles = slugArg
    ? files.filter((f) => f.replace(/\.(mdx|md)$/, '') === slugArg)
    : files

  if (slugArg && targetFiles.length === 0) {
    console.error(`No blog post matched --slug=${slugArg}.`)
    process.exit(1)
  }

  let generated = 0
  let skipped = 0
  const cueRegex = new RegExp(CODE_CUE_SOURCE, 'g')

  for (const file of targetFiles) {
    if (limit !== null && generated >= limit) break

    const slug = file.replace(/\.(mdx|md)$/, '')
    const fullPath = path.join(BLOG_DIR, file)
    const content = await fs.readFile(fullPath, 'utf8')
    const { rawFrontmatter, body, fields } = parseFrontmatter(content)

    if (fields.draft || !body.trim()) {
      skipped += 1
      continue
    }

    if (fields.audioUrl && !isForce && !shouldCleanR2) {
      console.log(`[skip: already has audio] ${file}`)
      skipped += 1
      continue
    }

    const script = mdxToSpeechScript(fields.title ?? slug, body)
    const codeCueCount = (script.match(cueRegex) ?? []).length

    if (isDryRun) {
      console.log(
        `[dry-run] ${file} -> ${script.length} chars, ${splitIntoChunks(script).length} chunks, ${codeCueCount} code cue(s)`
      )
      generated += 1
      continue
    }

    console.log(
      `Generating WebM audio for ${file} (${voiceArg}, ${codeCueCount} code cue(s))...`
    )
    const mp3Buffer = await synthesizeArticleMp3(script, voiceArg)
    const { buffer: webmBuffer, duration } = await encodeToWebmOpus(
      mp3Buffer,
      slug
    )
    const sizeMb = (webmBuffer.length / (1024 * 1024)).toFixed(2)

    if (isLocalOnly) {
      const localPath = path.join(LOCAL_AUDIO_DIR, `${slug}.webm`)
      await fs.writeFile(localPath, webmBuffer)
      console.log(
        `[saved local] public/audio/${slug}.webm (${duration}, ${sizeMb} MB)`
      )
      generated += 1
      continue
    }

    const objectKey = `blog/${slug}.webm`
    await r2.client.send(
      new PutObjectCommand({
        Bucket: r2.bucket,
        Key: objectKey,
        Body: webmBuffer,
        ContentType: 'audio/webm',
        CacheControl: 'public, max-age=31536000, immutable',
      })
    )

    const audioUrl = `${r2.publicUrl}/${objectKey}`
    const nextFrontmatter = updateFrontmatterAudio(
      rawFrontmatter,
      audioUrl,
      duration
    )
    await fs.writeFile(
      fullPath,
      `---\n${nextFrontmatter}\n---\n${body.startsWith('\n') ? body : `\n${body}`}`,
      'utf8'
    )
    console.log(
      `[uploaded -> R2] ${objectKey} (${duration}, ${sizeMb} MB) -> ${audioUrl}`
    )
    generated += 1
  }

  console.log(
    `\nDone${isDryRun ? ' (dry run)' : ''}: ${generated} processed, ${skipped} skipped.`
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
