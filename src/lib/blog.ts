import { getCollection } from 'astro:content'
import { XMLParser } from 'fast-xml-parser'
import { siteConfig } from '@/config/site'
import { normalizeTags } from '@/lib/tags'

export interface UnifiedPost {
  id: string
  title: string
  description: string
  pubDate: Date
  tags: string[]
  readingTime: string
  featured: boolean
  source: 'local' | 'medium'
  href: string
  isExternal: boolean
  canonicalUrl?: string
  series?: {
    name: string
    order: number
  }
}

interface RawMediumItem {
  title?: string
  link?: string
  pubDate?: string
  category?: string | string[]
  'content:encoded'?: string
  description?: string
}

function stripHtml(html: string): string {
  return html
    .replace(/<figure[\s\S]*?<\/figure>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function estimateReadingTime(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  const minutes = Math.max(2, Math.ceil(words / 220))
  return `${minutes} min read`
}

function cleanMediumUrl(url: string): string {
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

function normalizeTitle(title: string): string {
  return title
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function extractMediumId(url: string): string | null {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '')
    const match = pathname.match(/-([a-f0-9]{10,12})$/i)
    return match ? match[1].toLowerCase() : null
  } catch {
    return null
  }
}

const mediumRssCache = new Map<string, Promise<UnifiedPost[]>>()

function fetchMediumRssPosts(username: string): Promise<UnifiedPost[]> {
  const key = username.trim()
  if (!key) return Promise.resolve([])

  const cached = mediumRssCache.get(key)
  if (cached) return cached

  const promise = loadMediumRssPosts(key)
  mediumRssCache.set(key, promise)
  return promise
}

async function loadMediumRssPosts(username: string): Promise<UnifiedPost[]> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 4500)

  try {
    const feedUrl = `https://medium.com/feed/@${encodeURIComponent(username)}`
    const response = await fetch(feedUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    })

    if (!response.ok) {
      console.warn(
        `[medium-rss] Received status ${response.status} from ${feedUrl}`
      )
      return []
    }

    const xml = await response.text()
    const parser = new XMLParser({
      ignoreAttributes: false,
      trimValues: true,
    })
    const parsed = parser.parse(xml)
    const rawItems = parsed?.rss?.channel?.item
    const items: RawMediumItem[] = Array.isArray(rawItems)
      ? rawItems
      : rawItems
        ? [rawItems]
        : []

    return items
      .map((item, idx): UnifiedPost | null => {
        if (!item.title || !item.link) return null
        const cleanUrl = cleanMediumUrl(item.link)
        if (!cleanUrl) return null
        const bodyText = stripHtml(
          item['content:encoded'] || item.description || ''
        )
        const excerpt =
          bodyText.length > 165
            ? `${bodyText.slice(0, 162).trimEnd()}…`
            : bodyText
        const categories = Array.isArray(item.category)
          ? item.category
          : item.category
            ? [item.category]
            : []
        const tags = normalizeTags(categories.map(String))

        const parsedDate = item.pubDate ? new Date(item.pubDate) : new Date()
        const pubDate = Number.isNaN(parsedDate.getTime())
          ? new Date()
          : parsedDate

        return {
          id: `medium-rss-${idx}`,
          title: item.title,
          description: excerpt || 'Read the full story on Medium.',
          pubDate,
          tags,
          readingTime: bodyText ? estimateReadingTime(bodyText) : '5 min read',
          featured: false,
          source: 'medium',
          href: cleanUrl,
          isExternal: true,
        }
      })
      .filter((post): post is UnifiedPost => post !== null)
  } catch (error) {
    console.warn(
      '[medium-rss] Skipping remote Medium sync:',
      (error as Error).message
    )
    return []
  } finally {
    clearTimeout(timeout)
  }
}

export async function getAllPosts(): Promise<UnifiedPost[]> {
  const entries = await getCollection('blog', ({ data }) => !data.draft)

  const localPosts: UnifiedPost[] = entries.map((entry) => {
    const isExternalMedium =
      entry.data.source === 'medium' && Boolean(entry.data.externalUrl)
    return {
      id: entry.id,
      title: entry.data.title,
      description: entry.data.description,
      pubDate: entry.data.pubDate,
      tags: entry.data.tags,
      readingTime: entry.data.readingTime,
      featured: entry.data.featured,
      source: entry.data.source,
      href: isExternalMedium ? entry.data.externalUrl! : `/blog/${entry.id}`,
      isExternal: isExternalMedium,
      canonicalUrl: entry.data.canonicalUrl,
      series: entry.data.series,
    }
  })

  const mediumRssPosts = await fetchMediumRssPosts(siteConfig.mediumUsername)

  // Deduplicate RSS items against curated/local entries by normalized URL, Medium post ID, or normalized title
  const seenUrls = new Set(
    localPosts
      .flatMap((p) => [
        p.isExternal ? cleanMediumUrl(p.href) : null,
        p.canonicalUrl ? cleanMediumUrl(p.canonicalUrl) : null,
      ])
      .filter((v): v is string => Boolean(v))
  )
  const seenMediumIds = new Set(
    localPosts
      .flatMap((p) => [
        p.isExternal ? extractMediumId(p.href) : null,
        p.canonicalUrl ? extractMediumId(p.canonicalUrl) : null,
      ])
      .filter((v): v is string => Boolean(v))
  )
  const seenTitles = new Set(localPosts.map((p) => normalizeTitle(p.title)))

  const uniqueMediumPosts = mediumRssPosts.filter((post) => {
    const normalizedUrl = cleanMediumUrl(post.href)
    const mediumId = extractMediumId(post.href)
    const normalizedTitle = normalizeTitle(post.title)
    return (
      !seenUrls.has(normalizedUrl) &&
      !(mediumId && seenMediumIds.has(mediumId)) &&
      !seenTitles.has(normalizedTitle)
    )
  })

  return [...localPosts, ...uniqueMediumPosts].sort(
    (a, b) => b.pubDate.getTime() - a.pubDate.getTime()
  )
}

export function getSeriesPosts(
  seriesName: string,
  allPosts: UnifiedPost[]
): UnifiedPost[] {
  return allPosts
    .filter((post) => post.series?.name === seriesName)
    .sort((a, b) => (a.series?.order ?? 0) - (b.series?.order ?? 0))
}

export function getRelatedPosts(
  currentId: string,
  currentTags: string[],
  allPosts: UnifiedPost[],
  limit = 3
): UnifiedPost[] {
  const tagSet = new Set(currentTags.map((t) => t.toLowerCase()))

  return allPosts
    .filter((post) => post.id !== currentId)
    .map((post) => {
      const sharedTags = post.tags.reduce(
        (count, tag) => count + (tagSet.has(tag.toLowerCase()) ? 1 : 0),
        0
      )
      return { post, sharedTags }
    })
    .filter((entry) => entry.sharedTags > 0)
    .sort((a, b) => {
      if (b.sharedTags !== a.sharedTags) return b.sharedTags - a.sharedTags
      return b.post.pubDate.getTime() - a.post.pubDate.getTime()
    })
    .slice(0, limit)
    .map((entry) => entry.post)
}

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

const LONG_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
})

export function formatDate(
  date: Date,
  style: 'short' | 'long' = 'short'
): string {
  return (style === 'long' ? LONG_DATE_FORMATTER : SHORT_DATE_FORMATTER).format(
    date
  )
}
