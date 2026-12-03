export function estimateReadingTime(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  const minutes = Math.max(2, Math.ceil(words / 220))
  return `${minutes} min read`
}

export function cleanMediumUrl(url: string): string {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return ''
    }
    parsed.search = ''
    return parsed.toString()
  } catch {
    return ''
  }
}

export function normalizeTitle(title: string): string {
  return title
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export function extractMediumId(url: string): string | null {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '')
    const match = pathname.match(/-([a-f0-9]{10,12})$/i)
    return match ? match[1].toLowerCase() : null
  } catch {
    return null
  }
}

export function parseDateOrNow(raw?: string): Date {
  const parsed = raw ? new Date(raw) : new Date()
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed
}
