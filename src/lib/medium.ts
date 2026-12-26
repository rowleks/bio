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

export function extractMediumId(url: string): string | null {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '')
    const match = pathname.match(/-([a-f0-9]{10,12})$/i)
    return match ? match[1].toLowerCase() : null
  } catch {
    return null
  }
}
