const AUDIO_CACHE_NAME = 'article-audio-v1'
const CUES_CACHE_NAME = 'article-cues-v1'
const MAX_CACHED_AUDIO_ENTRIES = 12
const MAX_CACHED_CUES_ENTRIES = 32
const MAX_AUDIO_BYTES = 50 * 1024 * 1024
const ALLOWED_AUDIO_ORIGIN = 'https://media.rowlandmomoh.com'
const AUDIO_MIME_REGEX = /^audio\/(?:webm|ogg|mpeg|mp4|aac|wav|flac)(?:\s*;|$)/i

export function isAllowedAudioUrl(rawUrl: string): boolean {
  if (!rawUrl) return false
  try {
    const parsed = new URL(rawUrl)
    return (
      parsed.protocol === 'https:' && parsed.origin === ALLOWED_AUDIO_ORIGIN
    )
  } catch {
    return false
  }
}

function isAllowedAudioMime(contentType: string | null | undefined): boolean {
  return typeof contentType === 'string' && AUDIO_MIME_REGEX.test(contentType)
}

function getSlugPrefixFromAudioUrl(url: string): string | null {
  try {
    const { pathname } = new URL(url)
    const match = pathname.match(/^(\/blog\/[^/.]+)\.[a-f0-9]{8}\.webm$/i)
    return match ? match[1] : null
  } catch {
    return null
  }
}

async function pruneCacheEntries(
  cache: Cache,
  maxEntries: number,
  excludeUrl?: string
): Promise<void> {
  try {
    const keys = await cache.keys()
    if (keys.length < maxEntries) return
    const excess = keys.length - maxEntries + 1
    const toDelete = keys
      .filter((req) => req.url !== excludeUrl)
      .slice(0, excess)
    if (toDelete.length > 0) {
      await Promise.all(toDelete.map((req) => cache.delete(req)))
    }
  } catch {
    // ignore cache pruning errors
  }
}

async function deleteStaleHashedAudio(
  cache: Cache,
  currentUrl: string
): Promise<void> {
  const slugPrefix = getSlugPrefixFromAudioUrl(currentUrl)
  if (!slugPrefix) return
  try {
    const keys = await cache.keys()
    const stale = keys.filter((req) => {
      if (req.url === currentUrl) return false
      try {
        return new URL(req.url).pathname.startsWith(`${slugPrefix}.`)
      } catch {
        return false
      }
    })
    if (stale.length > 0) {
      await Promise.all(stale.map((req) => cache.delete(req)))
    }
  } catch {
    // ignore stale cleanup errors
  }
}

export async function readCachedAudioBlobUrl(
  url: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (!isAllowedAudioUrl(url) || !('caches' in window)) return null
  try {
    const cache = await window.caches.open(AUDIO_CACHE_NAME)
    const match = await cache.match(url)
    if (!match) return null

    const headerType = match.headers.get('content-type')
    const blob = await match.blob()
    const effectiveType = blob.type || headerType
    if (
      blob.size === 0 ||
      blob.size > MAX_AUDIO_BYTES ||
      !isAllowedAudioMime(effectiveType)
    ) {
      await cache.delete(url)
      return null
    }
    if (signal?.aborted) return null
    return URL.createObjectURL(blob)
  } catch {
    return null
  }
}

export async function deleteCachedAudio(url: string): Promise<void> {
  if (!url || !('caches' in window)) return
  try {
    const cache = await window.caches.open(AUDIO_CACHE_NAME)
    await cache.delete(url)
  } catch {
    // ignore cache delete errors
  }
}

export async function cacheAudioInBackground(
  url: string,
  signal?: AbortSignal
): Promise<boolean> {
  if (!isAllowedAudioUrl(url) || !('caches' in window)) return false
  try {
    const cache = await window.caches.open(AUDIO_CACHE_NAME)
    const existing = await cache.match(url)
    if (existing) return true

    const res = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      signal,
    })
    if (
      res.status !== 200 ||
      res.type === 'opaque' ||
      signal?.aborted ||
      !isAllowedAudioMime(res.headers.get('content-type'))
    ) {
      return false
    }

    const contentLength = Number(res.headers.get('content-length') ?? '0')
    if (Number.isFinite(contentLength) && contentLength > MAX_AUDIO_BYTES) {
      return false
    }

    await deleteStaleHashedAudio(cache, url)
    await pruneCacheEntries(cache, MAX_CACHED_AUDIO_ENTRIES, url)
    await cache.put(url, res)
    return true
  } catch {
    return false
  }
}

export async function readCachedCues(url: string): Promise<unknown> {
  if (!url || !('caches' in window)) return null
  try {
    const cache = await window.caches.open(CUES_CACHE_NAME)
    const match = await cache.match(url)
    if (!match) return null
    return (await match.json()) as unknown
  } catch {
    return null
  }
}

export async function writeCachedCues(
  url: string,
  data: unknown
): Promise<void> {
  if (!url || !('caches' in window)) return
  try {
    const cache = await window.caches.open(CUES_CACHE_NAME)
    await pruneCacheEntries(cache, MAX_CACHED_CUES_ENTRIES, url)
    const response = new Response(JSON.stringify(data), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
    await cache.put(url, response)
  } catch {
    // ignore cache write errors
  }
}
