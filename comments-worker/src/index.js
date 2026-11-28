const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,119}$/
const ALLOWED_REACTIONS = new Set(['like', 'love', 'insightful', 'fire'])

function emptyReactionMap() {
  return { like: 0, love: 0, insightful: 0, fire: 0 }
}

function isAllowedOrigin(origin, env) {
  if (!origin) return false
  try {
    const url = new URL(origin)
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
      return true
    }
  } catch {
    return false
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

function json(data, status, request, env) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(request, env),
    },
  })
}

function timingSafeEqual(a, b) {
  const enc = new TextEncoder()
  const bufA = enc.encode(a)
  const bufB = enc.encode(b)
  if (bufA.byteLength !== bufB.byteLength) return false
  let diff = 0
  for (let i = 0; i < bufA.byteLength; i++) {
    diff |= bufA[i] ^ bufB[i]
  }
  return diff === 0
}

function isAuthorizedAdmin(request, env) {
  const expected = env.ADMIN_SECRET || ''
  if (!expected) return false
  const auth = request.headers.get('Authorization') || ''
  if (!auth.startsWith('Bearer ')) return false
  const provided = auth.slice(7).trim()
  if (!provided) return false
  return timingSafeEqual(provided, expected)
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(request, env),
      })
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      return json({ ok: true }, 200, request, env)
    }

    if (url.pathname === '/admin/comments' && request.method === 'GET') {
      if (!isAuthorizedAdmin(request, env)) {
        return json({ error: 'Unauthorized' }, 401, request, env)
      }

      const { results } = await env.DB.prepare(
        'SELECT id, post_slug, parent_id, author_name, body, status, created_at FROM comments ORDER BY created_at DESC LIMIT 200'
      ).all()

      return json({ comments: results || [] }, 200, request, env)
    }

    if (
      url.pathname.startsWith('/admin/comments/') &&
      request.method === 'DELETE'
    ) {
      if (!isAuthorizedAdmin(request, env)) {
        return json({ error: 'Unauthorized' }, 401, request, env)
      }

      const id = decodeURIComponent(
        url.pathname.slice('/admin/comments/'.length)
      ).trim()
      if (!id) {
        return json({ error: 'Missing comment id.' }, 400, request, env)
      }

      await env.DB.prepare(
        'DELETE FROM comment_reactions WHERE comment_id = ? OR comment_id IN (SELECT id FROM comments WHERE parent_id = ?)'
      )
        .bind(id, id)
        .run()

      await env.DB.prepare('DELETE FROM comments WHERE id = ? OR parent_id = ?')
        .bind(id, id)
        .run()

      return json({ ok: true, deletedId: id }, 200, request, env)
    }

    if (url.pathname === '/reactions/summary' && request.method === 'GET') {
      const { results } = await env.DB.prepare(
        'SELECT post_slug, SUM(count) AS total FROM post_reactions WHERE count > 0 GROUP BY post_slug'
      ).all()

      const totals = {}
      for (const row of results || []) {
        totals[row.post_slug] = Number(row.total) || 0
      }

      return json({ totals }, 200, request, env)
    }

    if (url.pathname === '/reactions' && request.method === 'GET') {
      const slug = (url.searchParams.get('slug') || '').trim()
      if (!SLUG_RE.test(slug)) {
        return json({ error: 'Invalid post slug.' }, 400, request, env)
      }
      const reactions = await getPostReactionMap(env.DB, slug)
      return json({ reactions }, 200, request, env)
    }

    if (url.pathname === '/reactions' && request.method === 'POST') {
      let payload
      try {
        payload = await request.json()
      } catch {
        return json({ error: 'Invalid JSON body.' }, 400, request, env)
      }

      const slug = String(payload?.slug || '').trim()
      const reaction = String(payload?.reaction || '').trim()
      const delta = Number(payload?.delta)

      if (!SLUG_RE.test(slug)) {
        return json({ error: 'Invalid post slug.' }, 400, request, env)
      }
      if (!ALLOWED_REACTIONS.has(reaction)) {
        return json({ error: 'Invalid reaction.' }, 400, request, env)
      }
      if (delta !== 1 && delta !== -1) {
        return json({ error: 'Delta must be 1 or -1.' }, 400, request, env)
      }

      const initial = delta > 0 ? 1 : 0
      await env.DB.prepare(
        `INSERT INTO post_reactions (post_slug, reaction, count)
         VALUES (?, ?, ?)
         ON CONFLICT (post_slug, reaction)
         DO UPDATE SET count = MAX(0, count + ?)`
      )
        .bind(slug, reaction, initial, delta)
        .run()

      const reactions = await getPostReactionMap(env.DB, slug)
      return json({ reactions }, 200, request, env)
    }

    const commentReactionMatch = url.pathname.match(
      /^\/comments\/([^/]+)\/reactions$/
    )
    if (commentReactionMatch && request.method === 'POST') {
      const commentId = decodeURIComponent(commentReactionMatch[1]).trim()
      if (!commentId) {
        return json({ error: 'Invalid comment id.' }, 400, request, env)
      }

      let payload
      try {
        payload = await request.json()
      } catch {
        return json({ error: 'Invalid JSON body.' }, 400, request, env)
      }

      const reaction = String(payload?.reaction || '').trim()
      const delta = Number(payload?.delta)

      if (!ALLOWED_REACTIONS.has(reaction)) {
        return json({ error: 'Invalid reaction.' }, 400, request, env)
      }
      if (delta !== 1 && delta !== -1) {
        return json({ error: 'Delta must be 1 or -1.' }, 400, request, env)
      }

      const exists = await env.DB.prepare(
        'SELECT id FROM comments WHERE id = ? AND status = ?'
      )
        .bind(commentId, 'approved')
        .first()
      if (!exists) {
        return json({ error: 'Comment not found.' }, 404, request, env)
      }

      const initial = delta > 0 ? 1 : 0
      await env.DB.prepare(
        `INSERT INTO comment_reactions (comment_id, reaction, count)
         VALUES (?, ?, ?)
         ON CONFLICT (comment_id, reaction)
         DO UPDATE SET count = MAX(0, count + ?)`
      )
        .bind(commentId, reaction, initial, delta)
        .run()

      const reactions = await getCommentReactionMap(env.DB, commentId)
      return json({ reactions }, 200, request, env)
    }

    if (url.pathname === '/comments' && request.method === 'GET') {
      const slug = (url.searchParams.get('slug') || '').trim()
      if (!SLUG_RE.test(slug)) {
        return json({ error: 'Invalid post slug.' }, 400, request, env)
      }

      const { results } = await env.DB.prepare(
        'SELECT id, post_slug, parent_id, author_name, body, created_at FROM comments WHERE post_slug = ? AND status = ? ORDER BY created_at ASC LIMIT 200'
      )
        .bind(slug, 'approved')
        .all()

      const rows = results || []
      const reactionById = new Map()

      if (rows.length > 0) {
        const placeholders = rows.map(() => '?').join(',')
        const { results: reactionRows } = await env.DB.prepare(
          `SELECT comment_id, reaction, count FROM comment_reactions WHERE comment_id IN (${placeholders})`
        )
          .bind(...rows.map((r) => r.id))
          .all()

        for (const r of reactionRows || []) {
          if (!ALLOWED_REACTIONS.has(r.reaction)) continue
          const map = reactionById.get(r.comment_id) || emptyReactionMap()
          map[r.reaction] = Number(r.count) || 0
          reactionById.set(r.comment_id, map)
        }
      }

      const comments = rows.map((row) => ({
        ...row,
        reactions: reactionById.get(row.id) || emptyReactionMap(),
      }))

      return json({ comments }, 200, request, env)
    }

    if (url.pathname === '/comments' && request.method === 'POST') {
      let payload
      try {
        payload = await request.json()
      } catch {
        return json({ error: 'Invalid JSON body.' }, 400, request, env)
      }

      const slug = String(payload?.slug || '').trim()
      const authorName = String(payload?.authorName || '').trim()
      const body = String(payload?.body || '').trim()
      const parentId = payload?.parentId
        ? String(payload.parentId).trim()
        : null
      const turnstileToken = String(payload?.turnstileToken || '')

      if (!SLUG_RE.test(slug)) {
        return json({ error: 'Invalid post slug.' }, 400, request, env)
      }
      if (authorName.length < 1 || authorName.length > 60) {
        return json(
          { error: 'Name must be between 1 and 60 characters.' },
          400,
          request,
          env
        )
      }
      if (body.length < 2 || body.length > 2000) {
        return json(
          { error: 'Comment must be between 2 and 2000 characters.' },
          400,
          request,
          env
        )
      }

      const clientIp = request.headers.get('CF-Connecting-IP') || ''
      const verified = await verifyTurnstile(turnstileToken, clientIp, env)
      if (!verified) {
        return json(
          { error: 'Verification failed. Please try again.' },
          403,
          request,
          env
        )
      }

      if (parentId) {
        const parent = await env.DB.prepare(
          'SELECT id FROM comments WHERE id = ? AND post_slug = ? AND status = ?'
        )
          .bind(parentId, slug, 'approved')
          .first()
        if (!parent) {
          return json({ error: 'Parent comment not found.' }, 400, request, env)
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
        env
      )
    }

    return json({ error: 'Not found' }, 404, request, env)
  },
}
