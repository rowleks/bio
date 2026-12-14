const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,119}$/
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ALLOWED_REACTIONS = new Set(['like', 'love', 'insightful', 'fire'])
const MAX_JSON_BODY_BYTES = 8192
const SMALL_JSON_BODY_BYTES = 1024
const ADMIN_SESSION_TTL_SECONDS = 2 * 60 * 60

const RATE_LIMITS = {
  adminAuthFail: { max: 10, windowSec: 15 * 60 },
  commentPost: { max: 5, windowSec: 10 * 60 },
  reactionPost: { max: 30, windowSec: 60 },
  contactPost: { max: 3, windowSec: 60 * 60 },
}

const NO_STORE = { 'Cache-Control': 'no-store' }
const PUBLIC_CACHE = {
  'Cache-Control': 'public, max-age=15, stale-while-revalidate=60',
}

// Shared configuration for post and comment reactions. The SQL identifiers
// are fixed constants (never user input), so they are safe to interpolate.
const REACTION_TARGETS = {
  post: {
    table: 'post_reactions',
    idColumn: 'post_slug',
    invalidMessage: 'Invalid post slug.',
    isValidId: (id) => SLUG_RE.test(id),
    readId: (payload) =>
      typeof payload?.slug === 'string' ? payload.slug.trim() : '',
  },
  comment: {
    table: 'comment_reactions',
    idColumn: 'comment_id',
    invalidMessage: 'Invalid comment id.',
    isValidId: (id) => UUID_RE.test(id),
    requireApprovedComment: true,
  },
}

const enc = new TextEncoder()

function emptyReactionMap() {
  return { like: 0, love: 0, insightful: 0, fire: 0 }
}

function isAllowedOrigin(origin, env) {
  if (!origin) return false
  if (env.ALLOW_LOCALHOST === 'true') {
    try {
      const url = new URL(origin)
      if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
        return true
      }
    } catch {
      return false
    }
  }
  const allowed = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return allowed.includes(origin)
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || ''
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
  if (isAllowedOrigin(origin, env)) {
    headers['Access-Control-Allow-Origin'] = origin
  }
  return headers
}

function json(data, status, request, env, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      ...corsHeaders(request, env),
      ...extraHeaders,
    },
  })
}

function errorResponse(message, status, request, env, extraHeaders) {
  return json({ error: message }, status, request, env, {
    ...NO_STORE,
    ...extraHeaders,
  })
}

function rejectDisallowedCrossOrigin(request, env) {
  const origin = request.headers.get('Origin')
  if (origin && !isAllowedOrigin(origin, env)) {
    return errorResponse('Origin not allowed.', 403, request, env)
  }
  return null
}

function safeDecodeParam(raw) {
  try {
    return decodeURIComponent(raw).trim()
  } catch {
    return null
  }
}

async function readJsonBody(request, maxBytes = MAX_JSON_BODY_BYTES) {
  const contentLength = Number(request.headers.get('Content-Length') || '0')
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { error: 'Payload too large.', status: 413 }
  }

  let raw
  try {
    raw = await request.text()
  } catch {
    return { error: 'Invalid request body.', status: 400 }
  }

  if (enc.encode(raw).byteLength > maxBytes) {
    return { error: 'Payload too large.', status: 413 }
  }

  try {
    return { data: JSON.parse(raw) }
  } catch {
    return { error: 'Invalid JSON body.', status: 400 }
  }
}

async function timingSafeEqual(a, b) {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ])
  return crypto.subtle.timingSafeEqual(hashA, hashB)
}

function toBase64Url(buffer) {
  const bytes = new Uint8Array(buffer)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i])
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function hmacSign(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message))
  return toBase64Url(sig)
}

function normalizeIpForRateLimit(rawIp) {
  const ip = (rawIp || '').trim()
  if (!ip || ip === 'unknown') return 'unknown'
  // Collapse IPv6 addresses to their /64 prefix so rotating lower 64 bits
  // cannot bypass rate limits or reaction deduplication.
  if (ip.includes(':')) {
    const clean = ip.split('%')[0]
    const parts = clean.split('::')
    if (parts.length <= 2) {
      const left = parts[0] ? parts[0].split(':').filter(Boolean) : []
      const right = parts[1] ? parts[1].split(':').filter(Boolean) : []
      const missing = Math.max(0, 8 - left.length - right.length)
      const full = [...left, ...Array(missing).fill('0'), ...right]
      if (full.length === 8) {
        return `${full
          .slice(0, 4)
          .map((g) => g.padStart(4, '0').toLowerCase())
          .join(':')}::/64`
      }
    }
  }
  return ip
}

async function hashClientIp(request, env, purpose) {
  const rawIp =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  const ip = normalizeIpForRateLimit(rawIp)
  const salt =
    env.IP_HASH_SECRET ||
    env.TURNSTILE_SECRET ||
    env.ADMIN_SECRET ||
    'bio-comments'
  return hmacSign(salt, `${purpose}:${ip}`)
}

async function createAdminSessionToken(secret) {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_SESSION_TTL_SECONDS
  const payload = `admin.${exp}`
  const sig = await hmacSign(secret, payload)
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  }
}

async function verifyAdminSessionToken(token, secret) {
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== 'admin') return false
  const exp = Number.parseInt(parts[1], 10)
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return false
  }
  const expectedSig = await hmacSign(secret, `${parts[0]}.${parts[1]}`)
  return timingSafeEqual(parts[2], expectedSig)
}

async function isAuthorizedAdmin(request, env) {
  const expected = env.ADMIN_SECRET || ''
  if (!expected) return false
  const auth = request.headers.get('Authorization') || ''
  if (!auth.startsWith('Bearer ')) return false
  const provided = auth.slice(7).trim()
  if (!provided) return false

  if (provided.startsWith('admin.')) {
    return verifyAdminSessionToken(provided, expected)
  }
  return timingSafeEqual(provided, expected)
}

async function checkRateLimit(db, bucket, max, windowSec, ctx) {
  const nowSec = Math.floor(Date.now() / 1000)
  const nextReset = nowSec + windowSec

  const row = await db
    .prepare(
      `INSERT INTO rate_limits (bucket, count, reset_at)
       VALUES (?, 1, ?)
       ON CONFLICT (bucket) DO UPDATE SET
         count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
         reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END
       RETURNING count, reset_at`
    )
    .bind(bucket, nextReset, nowSec, nowSec, nextReset)
    .first()

  if (ctx && Math.random() < 0.02) {
    ctx.waitUntil(
      db
        .prepare('DELETE FROM rate_limits WHERE reset_at <= ?')
        .bind(nowSec)
        .run()
        .catch(() => {})
    )
  }

  const count = Number(row?.count ?? 0)
  const resetAt = Number(row?.reset_at ?? nextReset)
  return {
    allowed: count <= max,
    retryAfter: Math.max(1, resetAt - nowSec),
  }
}

async function isRateLimitedWithoutIncrement(db, bucket, max) {
  const nowSec = Math.floor(Date.now() / 1000)
  const row = await db
    .prepare('SELECT count, reset_at FROM rate_limits WHERE bucket = ?')
    .bind(bucket)
    .first()
  if (!row || Number(row.reset_at) <= nowSec) {
    return { blocked: false, retryAfter: 0 }
  }
  const count = Number(row.count)
  return {
    blocked: count >= max,
    retryAfter: Math.max(1, Number(row.reset_at) - nowSec),
  }
}

function recordAdminAuthFailure(env, bucket, ctx) {
  return checkRateLimit(
    env.DB,
    bucket,
    RATE_LIMITS.adminAuthFail.max,
    RATE_LIMITS.adminAuthFail.windowSec,
    ctx
  )
}

async function adminAuthPreCheck(request, env) {
  const ipHash = await hashClientIp(request, env, 'admin-auth')
  const bucket = `admin_auth:${ipHash}`
  const { blocked, retryAfter } = await isRateLimitedWithoutIncrement(
    env.DB,
    bucket,
    RATE_LIMITS.adminAuthFail.max
  )
  if (blocked) {
    return {
      bucket,
      error: errorResponse(
        'Too many failed attempts. Please try again later.',
        429,
        request,
        env,
        { 'Retry-After': String(retryAfter) }
      ),
    }
  }
  return { bucket, error: null }
}

async function requireAdmin(request, env, ctx) {
  const { bucket, error } = await adminAuthPreCheck(request, env)
  if (error) return error
  if (!(await isAuthorizedAdmin(request, env))) {
    await recordAdminAuthFailure(env, bucket, ctx)
    return errorResponse('Unauthorized', 401, request, env)
  }
  return null
}

async function enforceRateLimit(request, env, ctx, bucket, limit, message) {
  const { allowed, retryAfter } = await checkRateLimit(
    env.DB,
    bucket,
    limit.max,
    limit.windowSec,
    ctx
  )
  if (allowed) return null
  return errorResponse(message, 429, request, env, {
    'Retry-After': String(retryAfter),
  })
}

async function verifyTurnstile(token, clientIp, env, action = 'comment') {
  if (!env.TURNSTILE_SECRET) return false
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
    return false
  }
  const allowedHostnames = new Set(
    (env.TURNSTILE_HOSTNAMES || '')
      .split(',')
      .map((h) => h.trim())
      .filter(Boolean)
  )
  if (env.ALLOW_LOCALHOST === 'true') {
    allowedHostnames.add('localhost')
    allowedHostnames.add('127.0.0.1')
  }
  if (allowedHostnames.size === 0) return false

  const form = new URLSearchParams({
    secret: env.TURNSTILE_SECRET,
    response: token,
  })
  if (clientIp) form.set('remoteip', clientIp)

  try {
    const res = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: AbortSignal.timeout(10_000),
        body: form,
      }
    )
    if (!res.ok) return false
    const data = await res.json()
    return (
      data.success === true &&
      data.action === action &&
      allowedHostnames.has(data.hostname)
    )
  } catch {
    return false
  }
}

async function getReactionMap(db, targetType, targetId) {
  const { table, idColumn } = REACTION_TARGETS[targetType]
  const map = emptyReactionMap()
  const { results } = await db
    .prepare(`SELECT reaction, count FROM ${table} WHERE ${idColumn} = ?`)
    .bind(targetId)
    .all()
  for (const row of results || []) {
    if (ALLOWED_REACTIONS.has(row.reaction)) {
      map[row.reaction] = Number(row.count) || 0
    }
  }
  return map
}

async function applyReactionVote(
  db,
  targetType,
  targetId,
  reaction,
  delta,
  voterHash
) {
  if (delta > 0) {
    const voteRes = await db
      .prepare(
        `INSERT OR IGNORE INTO reaction_votes (target_type, target_id, reaction, voter_hash, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(targetType, targetId, reaction, voterHash, new Date().toISOString())
      .run()
    return (voteRes.meta?.changes ?? 0) > 0
  }

  const delRes = await db
    .prepare(
      `DELETE FROM reaction_votes
       WHERE target_type = ? AND target_id = ? AND reaction = ? AND voter_hash = ?`
    )
    .bind(targetType, targetId, reaction, voterHash)
    .run()
  return (delRes.meta?.changes ?? 0) > 0
}

// Handles both POST /reactions (post id from the body) and
// POST /comments/:id/reactions (comment id from the URL).
async function handleReactionVote(request, env, ctx, targetType, urlId) {
  const target = REACTION_TARGETS[targetType]
  const originErr = rejectDisallowedCrossOrigin(request, env)
  if (originErr) return originErr

  // A URL id is known (and validated) before rate limiting; a body id is
  // only available after parsing. The target config owns that distinction.
  if (!target.readId && !target.isValidId(urlId)) {
    return errorResponse(target.invalidMessage, 400, request, env)
  }

  const voterHash = await hashClientIp(request, env, 'reaction')
  const limited = await enforceRateLimit(
    request,
    env,
    ctx,
    `reaction_post:${voterHash}`,
    RATE_LIMITS.reactionPost,
    'Too many requests. Please slow down.'
  )
  if (limited) return limited

  const parsed = await readJsonBody(request, SMALL_JSON_BODY_BYTES)
  if (parsed.error) {
    return errorResponse(parsed.error, parsed.status, request, env)
  }

  const payload = parsed.data
  const targetId = target.readId ? target.readId(payload) : urlId
  if (target.readId && !target.isValidId(targetId)) {
    return errorResponse(target.invalidMessage, 400, request, env)
  }

  const reaction =
    typeof payload?.reaction === 'string' ? payload.reaction.trim() : ''
  const delta = Number(payload?.delta)

  if (!ALLOWED_REACTIONS.has(reaction)) {
    return errorResponse('Invalid reaction.', 400, request, env)
  }
  if (delta !== 1 && delta !== -1) {
    return errorResponse('Delta must be 1 or -1.', 400, request, env)
  }

  if (target.requireApprovedComment) {
    const exists = await env.DB.prepare(
      'SELECT id FROM comments WHERE id = ? AND status = ?'
    )
      .bind(targetId, 'approved')
      .first()
    if (!exists) {
      return errorResponse('Comment not found.', 404, request, env)
    }
  }

  const changed = await applyReactionVote(
    env.DB,
    targetType,
    targetId,
    reaction,
    delta,
    voterHash
  )
  if (changed) {
    const initial = delta > 0 ? 1 : 0
    await env.DB.prepare(
      `INSERT INTO ${target.table} (${target.idColumn}, reaction, count)
             VALUES (?, ?, ?)
             ON CONFLICT (${target.idColumn}, reaction)
             DO UPDATE SET count = MAX(0, count + ?)`
    )
      .bind(targetId, reaction, initial, delta)
      .run()
  }

  const reactions = await getReactionMap(env.DB, targetType, targetId)
  return json({ reactions }, 200, request, env, NO_STORE)
}

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

function stripControlChars(value) {
  return value.replace(/[\r\n\t\u0000-\u001f]+/g, ' ').trim()
}

async function handleContact(request, env, ctx) {
  const originErr = rejectDisallowedCrossOrigin(request, env)
  if (originErr) return originErr
  if (!isAllowedOrigin(request.headers.get('Origin'), env)) {
    return errorResponse('Origin not allowed.', 403, request, env)
  }
  if (!env.RESEND_API_KEY || !env.CONTACT_TO || !env.CONTACT_FROM) {
    return errorResponse('Contact form is not configured.', 503, request, env)
  }

  const ipHash = await hashClientIp(request, env, 'contact')
  const limited = await enforceRateLimit(
    request,
    env,
    ctx,
    `contact_post:${ipHash}`,
    RATE_LIMITS.contactPost,
    'Too many messages sent recently. Please try again later.'
  )
  if (limited) return limited

  const parsed = await readJsonBody(request, MAX_JSON_BODY_BYTES)
  if (parsed.error) {
    return errorResponse(parsed.error, parsed.status, request, env)
  }
  const payload = parsed.data

  // Honeypot: bots fill hidden fields. Pretend success.
  if (typeof payload?.website === 'string' && payload.website.length > 0) {
    return json({ ok: true }, 200, request, env, NO_STORE)
  }

  const name = stripControlChars(
    typeof payload?.name === 'string' ? payload.name : ''
  )
  const email = stripControlChars(
    typeof payload?.email === 'string' ? payload.email : ''
  )
  const message =
    typeof payload?.message === 'string' ? payload.message.trim() : ''
  const turnstileToken =
    typeof payload?.turnstileToken === 'string' ? payload.turnstileToken : ''

  if (name.length < 1 || name.length > 80) {
    return errorResponse('Name must be 1-80 characters.', 400, request, env)
  }
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    return errorResponse('Please enter a valid email.', 400, request, env)
  }
  if (message.length < 10 || message.length > 4000) {
    return errorResponse(
      'Message must be between 10 and 4000 characters.',
      400,
      request,
      env
    )
  }

  const clientIp = request.headers.get('CF-Connecting-IP') || ''
  const verified = await verifyTurnstile(
    turnstileToken,
    clientIp,
    env,
    'contact'
  )
  if (!verified) {
    return errorResponse(
      'Verification failed. Please try again.',
      403,
      request,
      env
    )
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from: env.CONTACT_FROM,
        to: [env.CONTACT_TO],
        reply_to: email,
        subject: `Portfolio contact: ${name}`.slice(0, 150),
        text: `From: ${name} <${email}>\n\n${message}`,
      }),
    })
    if (!res.ok) {
      console.error('Resend error', res.status, await res.text())
      return errorResponse('Could not send message.', 502, request, env)
    }
  } catch (err) {
    console.error('Resend request failed', err)
    return errorResponse('Could not send message.', 502, request, env)
  }

  return json({ ok: true }, 200, request, env, NO_STORE)
}

export default {
  async fetch(request, env, ctx) {
    try {
      const url = new URL(request.url)

      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: corsHeaders(request, env),
        })
      }

      if (url.pathname === '/health' && request.method === 'GET') {
        return json({ ok: true }, 200, request, env, NO_STORE)
      }

      if (url.pathname === '/admin/session' && request.method === 'POST') {
        const originErr = rejectDisallowedCrossOrigin(request, env)
        if (originErr) return originErr

        const { bucket, error } = await adminAuthPreCheck(request, env)
        if (error) return error

        const parsed = await readJsonBody(request, SMALL_JSON_BODY_BYTES)
        if (parsed.error) {
          return errorResponse(parsed.error, parsed.status, request, env)
        }

        const provided =
          typeof parsed.data?.secret === 'string'
            ? parsed.data.secret.trim()
            : ''
        const expected = env.ADMIN_SECRET || ''
        const valid =
          Boolean(expected && provided) &&
          (await timingSafeEqual(provided, expected))

        if (!valid) {
          await recordAdminAuthFailure(env, bucket, ctx)
          return errorResponse('Invalid admin secret.', 401, request, env)
        }

        const session = await createAdminSessionToken(expected)
        return json(session, 200, request, env, NO_STORE)
      }

      if (url.pathname === '/admin/comments' && request.method === 'GET') {
        const denied = await requireAdmin(request, env, ctx)
        if (denied) return denied

        const { results } = await env.DB.prepare(
          'SELECT id, post_slug, parent_id, author_name, body, status, created_at FROM comments ORDER BY created_at DESC LIMIT 200'
        ).all()

        return json({ comments: results || [] }, 200, request, env, NO_STORE)
      }

      if (
        url.pathname.startsWith('/admin/comments/') &&
        request.method === 'DELETE'
      ) {
        const originErr = rejectDisallowedCrossOrigin(request, env)
        if (originErr) return originErr

        const denied = await requireAdmin(request, env, ctx)
        if (denied) return denied

        const id = safeDecodeParam(
          url.pathname.slice('/admin/comments/'.length)
        )
        if (!id || !UUID_RE.test(id)) {
          return errorResponse('Invalid comment id.', 400, request, env)
        }

        await env.DB.batch([
          env.DB.prepare(
            `DELETE FROM reaction_votes
             WHERE target_type = 'comment'
               AND (target_id = ? OR target_id IN (SELECT id FROM comments WHERE parent_id = ?))`
          ).bind(id, id),
          env.DB.prepare(
            `DELETE FROM comment_reactions
             WHERE comment_id = ? OR comment_id IN (SELECT id FROM comments WHERE parent_id = ?)`
          ).bind(id, id),
          env.DB.prepare(
            'DELETE FROM comments WHERE id = ? OR parent_id = ?'
          ).bind(id, id),
        ])

        return json({ ok: true, deletedId: id }, 200, request, env, NO_STORE)
      }

      if (url.pathname === '/reactions/summary' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT post_slug, SUM(count) AS total FROM post_reactions GROUP BY post_slug HAVING total > 0'
        ).all()
        const totals = {}
        for (const row of results || []) {
          if (
            typeof row.post_slug === 'string' &&
            SLUG_RE.test(row.post_slug)
          ) {
            totals[row.post_slug] = Number(row.total) || 0
          }
        }
        return json({ totals }, 200, request, env, PUBLIC_CACHE)
      }

      if (url.pathname === '/reactions' && request.method === 'GET') {
        const slug = (url.searchParams.get('slug') || '').trim()
        if (!SLUG_RE.test(slug)) {
          return errorResponse('Invalid post slug.', 400, request, env)
        }
        const reactions = await getReactionMap(env.DB, 'post', slug)
        return json({ reactions }, 200, request, env, PUBLIC_CACHE)
      }

      if (url.pathname === '/reactions' && request.method === 'POST') {
        return handleReactionVote(request, env, ctx, 'post')
      }

      const commentReactionMatch = url.pathname.match(
        /^\/comments\/([^/]+)\/reactions$/
      )
      if (commentReactionMatch && request.method === 'POST') {
        return handleReactionVote(
          request,
          env,
          ctx,
          'comment',
          safeDecodeParam(commentReactionMatch[1])
        )
      }

      if (url.pathname === '/comments' && request.method === 'GET') {
        const slug = (url.searchParams.get('slug') || '').trim()
        if (!SLUG_RE.test(slug)) {
          return errorResponse('Invalid post slug.', 400, request, env)
        }

        const [commentsRes, reactionsRes] = await env.DB.batch([
          env.DB.prepare(
            'SELECT id, post_slug, parent_id, author_name, body, created_at FROM comments WHERE post_slug = ? AND status = ? ORDER BY created_at ASC LIMIT 200'
          ).bind(slug, 'approved'),
          env.DB.prepare(
            `SELECT cr.comment_id, cr.reaction, cr.count
             FROM comment_reactions cr
             WHERE cr.comment_id IN (
               SELECT id FROM comments WHERE post_slug = ? AND status = ? ORDER BY created_at ASC LIMIT 200
             )`
          ).bind(slug, 'approved'),
        ])

        const rows = commentsRes.results || []
        const reactionById = new Map()

        for (const r of reactionsRes.results || []) {
          if (!ALLOWED_REACTIONS.has(r.reaction)) continue
          const map = reactionById.get(r.comment_id) || emptyReactionMap()
          map[r.reaction] = Number(r.count) || 0
          reactionById.set(r.comment_id, map)
        }

        const comments = rows.map((row) => ({
          ...row,
          reactions: reactionById.get(row.id) || emptyReactionMap(),
        }))

        return json({ comments }, 200, request, env, PUBLIC_CACHE)
      }

      if (url.pathname === '/contact' && request.method === 'POST') {
        return handleContact(request, env, ctx)
      }

      if (url.pathname === '/comments' && request.method === 'POST') {
        const originErr = rejectDisallowedCrossOrigin(request, env)
        if (originErr) return originErr

        const ipHash = await hashClientIp(request, env, 'comment')
        const limited = await enforceRateLimit(
          request,
          env,
          ctx,
          `comment_post:${ipHash}`,
          RATE_LIMITS.commentPost,
          'Too many comments posted recently. Please wait a bit.'
        )
        if (limited) return limited

        const parsed = await readJsonBody(request, MAX_JSON_BODY_BYTES)
        if (parsed.error) {
          return errorResponse(parsed.error, parsed.status, request, env)
        }

        const payload = parsed.data
        const slug =
          typeof payload?.slug === 'string' ? payload.slug.trim() : ''
        const authorName =
          typeof payload?.authorName === 'string'
            ? payload.authorName.trim()
            : ''
        const body =
          typeof payload?.body === 'string' ? payload.body.trim() : ''
        const rawParentId =
          typeof payload?.parentId === 'string' ? payload.parentId.trim() : ''
        const parentId = rawParentId || null
        const turnstileToken =
          typeof payload?.turnstileToken === 'string'
            ? payload.turnstileToken
            : ''

        if (!SLUG_RE.test(slug)) {
          return errorResponse('Invalid post slug.', 400, request, env)
        }
        if (authorName.length < 1 || authorName.length > 60) {
          return errorResponse(
            'Name must be between 1 and 60 characters.',
            400,
            request,
            env
          )
        }
        if (body.length < 2 || body.length > 2000) {
          return errorResponse(
            'Comment must be between 2 and 2000 characters.',
            400,
            request,
            env
          )
        }
        if (parentId && !UUID_RE.test(parentId)) {
          return errorResponse('Invalid parent comment id.', 400, request, env)
        }

        const clientIp = request.headers.get('CF-Connecting-IP') || ''
        const verified = await verifyTurnstile(turnstileToken, clientIp, env)
        if (!verified) {
          return errorResponse(
            'Verification failed. Please try again.',
            403,
            request,
            env
          )
        }

        if (parentId) {
          const parent = await env.DB.prepare(
            'SELECT id, parent_id FROM comments WHERE id = ? AND post_slug = ? AND status = ?'
          )
            .bind(parentId, slug, 'approved')
            .first()
          if (!parent) {
            return errorResponse('Parent comment not found.', 400, request, env)
          }
          if (parent.parent_id !== null) {
            return errorResponse(
              'Replies are limited to one level.',
              400,
              request,
              env
            )
          }
        }

        const id = crypto.randomUUID()
        const createdAt = new Date().toISOString()

        await env.DB.prepare(
          'INSERT INTO comments (id, post_slug, parent_id, author_name, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
          .bind(id, slug, parentId, authorName, body, 'approved', createdAt)
          .run()

        return json(
          {
            comment: {
              id,
              post_slug: slug,
              parent_id: parentId,
              author_name: authorName,
              body,
              created_at: createdAt,
              reactions: emptyReactionMap(),
            },
          },
          201,
          request,
          env,
          NO_STORE
        )
      }

      return errorResponse('Not found', 404, request, env)
    } catch (err) {
      console.error('[comments-worker] Unhandled error:', err)
      return errorResponse('Internal server error.', 500, request, env)
    }
  },
}
