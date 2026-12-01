import { siteConfig } from '@/config/site'

export type JsonLdNode = {
  '@type': string
} & Record<string, unknown>

export interface BreadcrumbSchemaItem {
  name: string
  path: string
}

export interface PageSchemaOptions {
  path: string
  name: string
  description: string
}

export interface BlogPostingSchemaOptions {
  url: string
  title: string
  description: string
  pubDate: Date
  updatedDate?: Date
  tags: readonly string[]
  images: readonly string[]
  wordCount?: number
  audioUrl?: string
  audioDuration?: string
}

export interface CreativeWorkSchemaOptions {
  url: string
  title: string
  description: string
  year: string
  category: string
  stack: readonly string[]
  image: string
  liveUrl?: string
  repoUrl?: string
}

export function resolveSiteOrigin(site?: URL): string {
  return (site ?? siteConfig.siteUrl).toString().replace(/\/+$/, '')
}

export function buildPersonRefJsonLd(siteOrigin: string): JsonLdNode {
  return {
    '@type': 'Person',
    '@id': `${siteOrigin}/#person`,
    name: siteConfig.name,
    url: `${siteOrigin}/`,
  }
}

export function buildPersonJsonLd(siteOrigin: string): JsonLdNode {
  const sameAs = siteConfig.socials
    .filter((s) => s.href.startsWith('https://'))
    .map((s) => s.href)

  return {
    '@type': 'Person',
    '@id': `${siteOrigin}/#person`,
    name: siteConfig.name,
    url: `${siteOrigin}/`,
    image: `${siteOrigin}/images/avatar.jpg`,
    jobTitle: siteConfig.role,
    description: siteConfig.description,
    email: `mailto:${siteConfig.email}`,
    address: {
      '@type': 'PostalAddress',
      addressLocality: siteConfig.address.locality,
      addressCountry: siteConfig.address.countryCode,
    },
    sameAs,
  }
}

export function buildWebSiteJsonLd(siteOrigin: string): JsonLdNode {
  return {
    '@type': 'WebSite',
    '@id': `${siteOrigin}/#website`,
    name: siteConfig.name,
    url: `${siteOrigin}/`,
    description: siteConfig.description,
    inLanguage: 'en-US',
    publisher: {
      '@id': `${siteOrigin}/#person`,
    },
  }
}

export function buildProfilePageJsonLd(
  siteOrigin: string,
  options: { path: string; name: string }
): JsonLdNode {
  return {
    '@type': 'ProfilePage',
    url: new URL(options.path, siteOrigin).toString(),
    name: options.name,
    inLanguage: 'en-US',
    mainEntity: { '@id': `${siteOrigin}/#person` },
  }
}

export function buildCollectionPageJsonLd(
  siteOrigin: string,
  options: PageSchemaOptions
): JsonLdNode {
  return {
    '@type': 'CollectionPage',
    url: new URL(options.path, siteOrigin).toString(),
    name: options.name,
    description: options.description,
    inLanguage: 'en-US',
    author: buildPersonRefJsonLd(siteOrigin),
  }
}

export function buildWebPageJsonLd(
  siteOrigin: string,
  options: PageSchemaOptions
): JsonLdNode {
  return {
    '@type': 'WebPage',
    url: new URL(options.path, siteOrigin).toString(),
    name: options.name,
    description: options.description,
    inLanguage: 'en-US',
    author: buildPersonRefJsonLd(siteOrigin),
  }
}

export function buildBlogPostingJsonLd(
  siteOrigin: string,
  options: BlogPostingSchemaOptions
): JsonLdNode {
  const personRef = buildPersonRefJsonLd(siteOrigin)
  const isoAudioDuration = toIsoDuration(options.audioDuration)

  return {
    '@type': 'BlogPosting',
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': options.url,
    },
    url: options.url,
    headline: options.title,
    description: options.description,
    datePublished: options.pubDate.toISOString(),
    dateModified: (options.updatedDate ?? options.pubDate).toISOString(),
    inLanguage: 'en-US',
    image: [...options.images],
    author: personRef,
    publisher: personRef,
    ...(options.tags.length > 0 && {
      keywords: options.tags.join(', '),
      articleSection: options.tags[0],
    }),
    ...(options.wordCount &&
      options.wordCount > 0 && { wordCount: options.wordCount }),
    ...(options.audioUrl && {
      audio: {
        '@type': 'AudioObject',
        contentUrl: options.audioUrl,
        encodingFormat: 'audio/webm',
        name: options.title,
        ...(isoAudioDuration && { duration: isoAudioDuration }),
      },
    }),
  }
}

export function buildCreativeWorkJsonLd(
  siteOrigin: string,
  options: CreativeWorkSchemaOptions
): JsonLdNode {
  return {
    '@type': 'CreativeWork',
    url: options.url,
    name: options.title,
    description: options.description,
    dateCreated: options.year,
    genre: options.category,
    keywords: options.stack.join(', '),
    inLanguage: 'en-US',
    image: options.image,
    author: buildPersonRefJsonLd(siteOrigin),
    ...(options.liveUrl && { mainEntityOfPage: options.liveUrl }),
    ...(options.repoUrl && { sameAs: options.repoUrl }),
  }
}

export function buildBreadcrumbJsonLd(
  siteOrigin: string,
  items: readonly BreadcrumbSchemaItem[]
): JsonLdNode {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: new URL(item.path, siteOrigin).toString(),
    })),
  }
}

export function countMarkdownWords(markdown: string | undefined): number {
  if (!markdown) return 0
  const stripped = markdown
    .replace(/```[\s\S]*?```|~~~~[\s\S]*?~~~~/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return stripped ? stripped.split(' ').length : 0
}

export function isLikelyImageUrl(url: string): boolean {
  const trimmed = url.trim()
  if (!trimmed || trimmed.startsWith('//')) return false
  if (trimmed.startsWith('/')) return true

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false
    }
    if (parsed.hostname === 'cdn-images-1.medium.com') return true
    return /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(parsed.pathname)
  } catch {
    return false
  }
}

export function extractFirstMarkdownImage(
  markdown: string | undefined,
  siteOrigin: string
): string | undefined {
  if (!markdown) return undefined
  const withoutCodeFences = markdown.replace(
    /```[\s\S]*?```|~~~~[\s\S]*?~~~~/g,
    ' '
  )
  const regex = /!\[(?:[^[\]]|\[[^\]]*\])*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(withoutCodeFences)) !== null) {
    const candidate = match[1]?.trim()
    if (!candidate || !isLikelyImageUrl(candidate)) continue
    try {
      const resolved = new URL(candidate, siteOrigin)
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
        continue
      }
      return resolved.toString()
    } catch {
      continue
    }
  }
  return undefined
}

export function toIsoDuration(
  duration: string | undefined
): string | undefined {
  if (!duration) return undefined
  const rawParts = duration.trim().split(':')
  if (rawParts.some((p) => !/^\d+$/.test(p))) return undefined

  const parts = rawParts.map((p) => Number.parseInt(p, 10))
  if (parts.length === 2) {
    const [minutes, seconds] = parts
    if (seconds >= 60) return undefined
    return `PT${minutes}M${seconds}S`
  }
  if (parts.length === 3) {
    const [hours, minutes, seconds] = parts
    if (minutes >= 60 || seconds >= 60) return undefined
    return `PT${hours}H${minutes}M${seconds}S`
  }
  return undefined
}
