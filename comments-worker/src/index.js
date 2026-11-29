const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,119}$/
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ALLOWED_REACTIONS = new Set(['like', 'love', 'insightful', 'fire'])
const MAX_JSON_BODY_BYTES = 8192
const ADMIN_SESSION_TTL_SECONDS = 2 * 60 * 60

const RATE_LIMITS = {
  adminAuthFail: { max: 10, windowSec: 15 * 60 },
  commentPost: { max: 5, windowSec: 10 * 60 },
  reactionPost: { max: 30, windowSec: 60 },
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
      ...corsHeaders(request, env),
      ...extraHeaders,
    },
  })
}

function rejectDisallowedCrossOrigin(request, env) {
  const origin = request.headers.get('Origin')
  if (origin && !isAllowedOrigin(origin, env)) {
    return json({ error: 'Origin not allowed.' }, 403, request, env, {
      'Cache-Control': 'no-store',
    })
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

async function hashClientIp(request, env, purpose) {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown'
  const salt = env.ADMIN_SECRET || env.TURNSTILE_SECRET || 'bio-comments'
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

async function verifyTurnstile(token, clientIp, env) {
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
      data.action === 'comment' &&
      allowedHostnames.has(data.hostname)
    )
  } catch {
    return false
  }
}

async function getPostReactionMap(db, slug) {
  const map = emptyReactionMap()
  const { results } = await db
    .prepare('SELECT reaction, count FROM post_reactions WHERE post_slug = ?')
    .bind(slug)
    .all()
  for (const row of results || []) {
    if (ALLOWED_REACTIONS.has(row.reaction)) {
      map[row.reaction] = Number(row.count) || 0
    }
  }
  return map
}

async function getCommentReactionMap(db, commentId) {
  const map = emptyReactionMap()
  const { results } = await db
    .prepare(
      'SELECT reaction, count FROM comment_reactions WHERE comment_id = ?'
    )
    .bind(commentId)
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
        return json({ ok: true }, 200, request, env, {
          'Cache-Control': 'no-store',
        })
      }

      if (url.pathname === '/admin/session' && request.method === 'POST') {
        const originErr = rejectDisallowedCrossOrigin(request, env)
        if (originErr) return originErr

        const ipHash = await hashClientIp(request, env, 'admin-auth')
        const bucket = `admin_auth:${ipHash}`
        const preCheck = await isRateLimitedWithoutIncrement(
          env.DB,
          bucket,
          RATE_LIMITS.adminAuthFail.max
        )
        if (preCheck.blocked) {
          return json(
            { error: 'Too many failed attempts. Please try again later.' },
            429,
            request,
            env,
            {
              'Cache-Control': 'no-store',
              'Retry-After': String(preCheck.retryAfter),
            }
          )
        }

        const parsed = await readJsonBody(request, 1024)
        if (parsed.error) {
          return json({ error: parsed.error }, parsed.status, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const provided = String(parsed.data?.secret || '').trim()
        const expected = env.ADMIN_SECRET || ''
        const valid =
          Boolean(expected && provided) &&
          (await timingSafeEqual(provided, expected))

        if (!valid) {
          await checkRateLimit(
            env.DB,
            bucket,
            RATE_LIMITS.adminAuthFail.max,
            RATE_LIMITS.adminAuthFail.windowSec,
            ctx
          )
          return json({ error: 'Invalid admin secret.' }, 401, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const session = await createAdminSessionToken(expected)
        return json(session, 200, request, env, {
          'Cache-Control': 'no-store',
        })
      }

      if (url.pathname === '/admin/comments' && request.method === 'GET') {
        const ipHash = await hashClientIp(request, env, 'admin-auth')
        const bucket = `admin_auth:${ipHash}`
        const preCheck = await isRateLimitedWithoutIncrement(
          env.DB,
          bucket,
          RATE_LIMITS.adminAuthFail.max
        )
        if (preCheck.blocked) {
          return json(
            { error: 'Too many failed attempts. Please try again later.' },
            429,
            request,
            env,
            {
              'Cache-Control': 'no-store',
              'Retry-After': String(preCheck.retryAfter),
            }
          )
        }

        if (!(await isAuthorizedAdmin(request, env))) {
          await checkRateLimit(
            env.DB,
            bucket,
            RATE_LIMITS.adminAuthFail.max,
            RATE_LIMITS.adminAuthFail.windowSec,
            ctx
          )
          return json({ error: 'Unauthorized' }, 401, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const { results } = await env.DB.prepare(
          'SELECT id, post_slug, parent_id, author_name, body, status, created_at FROM comments ORDER BY created_at DESC LIMIT 200'
        ).all()

        return json({ comments: results || [] }, 200, request, env, {
          'Cache-Control': 'no-store',
        })
      }

      if (
        url.pathname.startsWith('/admin/comments/') &&
        request.method === 'DELETE'
      ) {
        const originErr = rejectDisallowedCrossOrigin(request, env)
        if (originErr) return originErr

        const ipHash = await hashClientIp(request, env, 'admin-auth')
        const bucket = `admin_auth:${ipHash}`
        const preCheck = await isRateLimitedWithoutIncrement(
          env.DB,
          bucket,
          RATE_LIMITS.adminAuthFail.max
        )
        if (preCheck.blocked) {
          return json(
            { error: 'Too many failed attempts. Please try again later.' },
            429,
            request,
            env,
            {
              'Cache-Control': 'no-store',
              'Retry-After': String(preCheck.retryAfter),
            }
          )
        }

        if (!(await isAuthorizedAdmin(request, env))) {
          await checkRateLimit(
            env.DB,
            bucket,
            RATE_LIMITS.adminAuthFail.max,
            RATE_LIMITS.adminAuthFail.windowSec,
            ctx
          )
          return json({ error: 'Unauthorized' }, 401, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const id = safeDecodeParam(
          url.pathname.slice('/admin/comments/'.length)
        )
        if (!id || !UUID_RE.test(id)) {
          return json({ error: 'Invalid comment id.' }, 400, request, env, {
            'Cache-Control': 'no-store',
          })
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

        return json({ ok: true, deletedId: id }, 200, request, env, {
          'Cache-Control': 'no-store',
        })
      }

      if (url.pathname === '/reactions' && request.method === 'GET') {
        const slug = (url.searchParams.get('slug') || '').trim()
        if (!SLUG_RE.test(slug)) {
          return json({ error: 'Invalid post slug.' }, 400, request, env)
        }
        const reactions = await getPostReactionMap(env.DB, slug)
        return json({ reactions }, 200, request, env, {
          'Cache-Control': 'public, max-age=15, stale-while-revalidate=60',
        })
      }

      if (url.pathname === '/reactions' && request.method === 'POST') {
        const originErr = rejectDisallowedCrossOrigin(request, env)
        if (originErr) return originErr

        const voterHash = await hashClientIp(request, env, 'reaction')
        const limit = await checkRateLimit(
          env.DB,
          `reaction_post:${voterHash}`,
          RATE_LIMITS.reactionPost.max,
          RATE_LIMITS.reactionPost.windowSec,
          ctx
        )
        if (!limit.allowed) {
          return json(
            { error: 'Too many requests. Please slow down.' },
            429,
            request,
            env,
            {
              'Cache-Control': 'no-store',
              'Retry-After': String(limit.retryAfter),
            }
          )
        }

        const parsed = await readJsonBody(request, 1024)
        if (parsed.error) {
          return json({ error: parsed.error }, parsed.status, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const payload = parsed.data
        const slug = String(payload?.slug || '').trim()
        const reaction = String(payload?.reaction || '').trim()
        const delta = Number(payload?.delta)

        if (!SLUG_RE.test(slug)) {
          return json({ error: 'Invalid post slug.' }, 400, request, env, {
            'Cache-Control': 'no-store',
          })
        }
        if (!ALLOWED_REACTIONS.has(reaction)) {
          return json({ error: 'Invalid reaction.' }, 400, request, env, {
            'Cache-Control': 'no-store',
          })
        }
        if (delta !== 1 && delta !== -1) {
          return json({ error: 'Delta must be 1 or -1.' }, 400, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const changed = await applyReactionVote(
          env.DB,
          'post',
          slug,
          reaction,
          delta,
          voterHash
        )

        if (changed) {
          const initial = delta > 0 ? 1 : 0
          await env.DB.prepare(
            `INSERT INTO post_reactions (post_slug, reaction, count)
             VALUES (?, ?, ?)
             ON CONFLICT (post_slug, reaction)
             DO UPDATE SET count = MAX(0, count + ?)`
          )
            .bind(slug, reaction, initial, delta)
            .run()
        }

        const reactions = await getPostReactionMap(env.DB, slug)
        return json({ reactions }, 200, request, env, {
          'Cache-Control': 'no-store',
        })
      }

      const commentReactionMatch = url.pathname.match(
        /^\/comments\/([^/]+)\/reactions$/
      )
      if (commentReactionMatch && request.method === 'POST') {
        const originErr = rejectDisallowedCrossOrigin(request, env)
        if (originErr) return originErr

        const commentId = safeDecodeParam(commentReactionMatch[1])
        if (!commentId || !UUID_RE.test(commentId)) {
          return json({ error: 'Invalid comment id.' }, 400, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const voterHash = await hashClientIp(request, env, 'reaction')
        const limit = await checkRateLimit(
          env.DB,
          `reaction_post:${voterHash}`,
          RATE_LIMITS.reactionPost.max,
          RATE_LIMITS.reactionPost.windowSec,
          ctx
        )
        if (!limit.allowed) {
          return json(
            { error: 'Too many requests. Please slow down.' },
            429,
            request,
            env,
            {
              'Cache-Control': 'no-store',
              'Retry-After': String(limit.retryAfter),
            }
          )
        }

        const parsed = await readJsonBody(request, 1024)
        if (parsed.error) {
          return json({ error: parsed.error }, parsed.status, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const payload = parsed.data
        const reaction = String(payload?.reaction || '').trim()
        const delta = Number(payload?.delta)

        if (!ALLOWED_REACTIONS.has(reaction)) {
          return json({ error: 'Invalid reaction.' }, 400, request, env, {
            'Cache-Control': 'no-store',
          })
        }
        if (delta !== 1 && delta !== -1) {
          return json({ error: 'Delta must be 1 or -1.' }, 400, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const exists = await env.DB.prepare(
          'SELECT id FROM comments WHERE id = ? AND status = ?'
        )
          .bind(commentId, 'approved')
          .first()
        if (!exists) {
          return json({ error: 'Comment not found.' }, 404, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const changed = await applyReactionVote(
          env.DB,
          'comment',
          commentId,
          reaction,
          delta,
          voterHash
        )

        if (changed) {
          const initial = delta > 0 ? 1 : 0
          await env.DB.prepare(
            `INSERT INTO comment_reactions (comment_id, reaction, count)
             VALUES (?, ?, ?)
             ON CONFLICT (comment_id, reaction)
             DO UPDATE SET count = MAX(0, count + ?)`
          )
            .bind(commentId, reaction, initial, delta)
            .run()
        }

        const reactions = await getCommentReactionMap(env.DB, commentId)
        return json({ reactions }, 200, request, env, {
          'Cache-Control': 'no-store',
        })
      }

      if (url.pathname === '/comments' && request.method === 'GET') {
        const slug = (url.searchParams.get('slug') || '').trim()
        if (!SLUG_RE.test(slug)) {
          return json({ error: 'Invalid post slug.' }, 400, request, env)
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

        return json({ comments }, 200, request, env, {
          'Cache-Control': 'public, max-age=15, stale-while-revalidate=60',
        })
      }

      if (url.pathname === '/comments' && request.method === 'POST') {
        const originErr = rejectDisallowedCrossOrigin(request, env)
        if (originErr) return originErr

        const ipHash = await hashClientIp(request, env, 'comment')
        const limit = await checkRateLimit(
          env.DB,
          `comment_post:${ipHash}`,
          RATE_LIMITS.commentPost.max,
          RATE_LIMITS.commentPost.windowSec,
          ctx
        )
        if (!limit.allowed) {
          return json(
            { error: 'Too many comments posted recently. Please wait a bit.' },
            429,
            request,
            env,
            {
              'Cache-Control': 'no-store',
              'Retry-After': String(limit.retryAfter),
            }
          )
        }

        const parsed = await readJsonBody(request, MAX_JSON_BODY_BYTES)
        if (parsed.error) {
          return json({ error: parsed.error }, parsed.status, request, env, {
            'Cache-Control': 'no-store',
          })
        }

        const payload = parsed.data
        const slug = String(payload?.slug || '').trim()
        const authorName = String(payload?.authorName || '').trim()
        const body = String(payload?.body || '').trim()
        const parentId = payload?.parentId
          ? String(payload.parentId).trim()
          : null
        const turnstileToken = String(payload?.turnstileToken || '')

        if (!SLUG_RE.test(slug)) {
          return json({ error: 'Invalid post slug.' }, 400, request, env, {
            'Cache-Control': 'no-store',
          })
        }
        if (authorName.length < 1 || authorName.length > 60) {
          return json(
            { error: 'Name must be between 1 and 60 characters.' },
            400,
            request,
            env,
            { 'Cache-Control': 'no-store' }
          )
        }
        if (body.length < 2 || body.length > 2000) {
          return json(
            { error: 'Comment must be between 2 and 2000 characters.' },
            400,
            request,
            env,
            { 'Cache-Control': 'no-store' }
          )
        }
        if (parentId && !UUID_RE.test(parentId)) {
          return json(
            { error: 'Invalid parent comment id.' },
            400,
            request,
            env,
            { 'Cache-Control': 'no-store' }
          )
        }

        const clientIp = request.headers.get('CF-Connecting-IP') || ''
        const verified = await verifyTurnstile(turnstileToken, clientIp, env)
        if (!verified) {
          return json(
            { error: 'Verification failed. Please try again.' },
            403,
            request,
            env,
            { 'Cache-Control': 'no-store' }
          )
        }

        if (parentId) {
          const parent = await env.DB.prepare(
            'SELECT id, parent_id FROM comments WHERE id = ? AND post_slug = ? AND status = ?'
          )
            .bind(parentId, slug, 'approved')
            .first()
          if (!parent) {
            return json(
              { error: 'Parent comment not found.' },
              400,
              request,
              env,
              { 'Cache-Control': 'no-store' }
            )
          }
          if (parent.parent_id !== null) {
            return json(
              { error: 'Replies are limited to one level.' },
              400,
              request,
              env,
              { 'Cache-Control': 'no-store' }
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
          { 'Cache-Control': 'no-store' }
        )
      }

      return json({ error: 'Not found' }, 404, request, env)
    } catch (err) {
      console.error('[comments-worker] Unhandled error:', err)
      return json({ error: 'Internal server error.' }, 500, request, env, {
        'Cache-Control': 'no-store',
      })
    }
  },
}
