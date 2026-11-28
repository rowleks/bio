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

const DEFAULT_VOICE = 'en-US-BrianNeural'
const MAX_CHUNK_CHARS = 2400
const CHUNK_CONCURRENCY = 3

const args = process.argv.slice(2)
const isDryRun = args.includes('--dry-run')
const isForce = args.includes('--force')
const isLocalOnly = args.includes('--local-only')
const shouldCleanR2 = args.includes('--clean-r2')
const slugArg = args.find((a) => a.startsWith('--slug='))?.split('=')[1]
const limitArg = args.find((a) => a.startsWith('--limit='))?.split('=')[1]
const limit = limitArg === undefined ? null : Number.parseInt(limitArg, 10)
if (limit !== null && (!Number.isInteger(limit) || limit <= 0)) {
  console.error(
    `Invalid --limit value "${limitArg}". Expected a positive integer.`
  )
  process.exit(1)
}
const voiceArg =
  args.find((a) => a.startsWith('--voice='))?.split('=')[1] ?? DEFAULT_VOICE

const LANG_LABELS = {
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  jsx: 'React',
  tsx: 'TypeScript React',
  bash: 'terminal',
  sh: 'terminal',
  shell: 'terminal',
  zsh: 'terminal',
  dockerfile: 'Dockerfile',
  yaml: 'YAML',
  yml: 'YAML',
  json: 'JSON',
  sql: 'SQL',
  html: 'HTML',
  css: 'CSS',
  python: 'Python',
  py: 'Python',
  markdown: 'Markdown',
  md: 'Markdown',
  dotenv: 'environment config',
}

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
    return m[1].trim().replace(/^['"]|['"]$/g, '')
  }

  return {
    rawFrontmatter,
    body,
    fields: {
      title: getField('title'),
      source: getField('source'),
      externalUrl: getField('externalUrl'),
      audioUrl: getField('audioUrl'),
      audioDuration: getField('audioDuration'),
      draft: getField('draft') === 'true',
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

  // Replace fenced code blocks (``` or ~~~) with a natural spoken cue
  text = text.replace(
    /^(?:```|~~~)([a-zA-Z0-9_+-]*)\s*\r?\n[\s\S]*?^(?:```|~~~)\s*$/gm,
    (_, lang) => `\n\n${codeBlockCue(lang)}\n\n`
  )

  // Collapse back-to-back code block cues if two snippets were adjacent
  text = text.replace(
    /(Read the [^\n.]+? in the article\.)(?:\s*\n+\s*Read the [^\n.]+? in the article\.)+/g,
    '$1'
  )

  // Remove JSX / HTML imports or tags that shouldn't be spoken
  text = text.replace(/^import\s+.+$/gm, '')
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
  text = text.replace(/`([^`]+)`/g, '$1')
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1')
  text = text.replace(/\*([^*]+)\*/g, '$1')
  text = text.replace(/_([^_]+)_/g, '$1')
  text = text.replace(/\\([{}[\]()\\*_#+-])/g, '$1')

  // Normalize symbols for cleaner pronunciation and valid Edge TTS SSML
  text = text
    .replace(/&lt;/g, ' less than ')
    .replace(/&gt;/g, ' greater than ')
    .replace(/&amp;/g, ' and ')
    .replace(/&/g, ' and ')
    .replace(/[<>]/g, ' ')
    .replace(/\s*→\s*/g, ' to ')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/[\u00a0\u200a]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  const cleanTitle = title
    .replace(/&amp;/g, ' and ')
    .replace(/&/g, ' and ')
    .replace(/[<>]/g, ' ')
    .trim()
    .replace(/[.!?]+$/, '')
  return `${cleanTitle}.\n\n${text}`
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
        if ((current + ' ' + sentence).length > maxChars) {
          pushCurrent()
        }
        current = current ? `${current} ${sentence.trim()}` : sentence.trim()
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
    await execFileAsync('ffmpeg', [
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
    ])

    let durationSeconds = (mp3Buffer.length * 8) / 48_000
    try {
      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        outPath,
      ])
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
    endpoint = parsed.origin
  } else if (rawAccountOrEndpoint.includes('.r2.cloudflarestorage.com')) {
    endpoint = `https://${rawAccountOrEndpoint.replace(/\/.*$/, '')}`
  } else {
    endpoint = `https://${rawAccountOrEndpoint}.r2.cloudflarestorage.com`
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
      await r2.client.send(
        new DeleteObjectsCommand({
          Bucket: r2.bucket,
          Delete: { Objects: keys.map((Key) => ({ Key })) },
        })
      )
      deletedTotal += keys.length
      for (const k of keys) {
        console.log(`[deleted from R2] ${k}`)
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
  if (/^audioUrl:/m.test(fm)) {
    fm = fm.replace(/^audioUrl:.*$/m, `audioUrl: '${audioUrl}'`)
  } else {
    fm += `\naudioUrl: '${audioUrl}'`
  }

  if (/^audioDuration:/m.test(fm)) {
    fm = fm.replace(/^audioDuration:.*$/m, `audioDuration: '${audioDuration}'`)
  } else {
    fm += `\naudioDuration: '${audioDuration}'`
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

  const files = (await fs.readdir(BLOG_DIR))
    .filter(
      (f) => (f.endsWith('.mdx') || f.endsWith('.md')) && !f.startsWith('_')
    )
    .sort()

  let generated = 0
  let skipped = 0

  for (const file of files) {
    if (limit !== null && generated >= limit) break

    const slug = file.replace(/\.(mdx|md)$/, '')
    if (slugArg && slug !== slugArg) continue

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
    const codeCueCount = (
      script.match(/Read the [^\n.]+? in the article\./g) ?? []
    ).length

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
      await fs.mkdir(LOCAL_AUDIO_DIR, { recursive: true })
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
