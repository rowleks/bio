import rss, { type RSSFeedItem } from '@astrojs/rss'
import { getContainerRenderer as getMDXRenderer } from '@astrojs/mdx'
import type { APIContext } from 'astro'
import { experimental_AstroContainer as AstroContainer } from 'astro/container'
import { loadRenderers } from 'astro:container'
import { getCollection, render } from 'astro:content'
import { siteConfig } from '@/config/site'
import { getAllPosts } from '@/lib/blog'

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function isLikelyImageUrl(url: string): boolean {
  if (!url) return false
  if (url.startsWith('/')) return true
  try {
    const parsed = new URL(url)
    if (parsed.hostname === 'cdn-images-1.medium.com') return true
    return /\.(png|jpe?g|webp|gif|avif|svg)(\?.*)?$/i.test(parsed.pathname)
  } catch {
    return false
  }
}

function extractCoverImage(
  body: string | undefined,
  postId: string,
  siteOrigin: string
): string {
  if (body) {
    // Match markdown images even when alt text contains nested [links](...)
    const regex = /!\[(?:[^[\]]|\[[^\]]*\])*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
    let match: RegExpExecArray | null
    while ((match = regex.exec(body)) !== null) {
      const candidate = match[1]?.trim()
      if (candidate && isLikelyImageUrl(candidate)) {
        return new URL(candidate, siteOrigin).toString()
      }
    }
  }
  return new URL(`/og/blog/${postId}.png`, siteOrigin).toString()
}

function inferImageMimeType(url: string): string {
  const lower = url.toLowerCase()
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  return 'image/png'
}

function absolutizeHtmlUrls(html: string, siteOrigin: string): string {
  return html.replace(
    /\b(href|src)=("|')(\/(?!\/)[^"']*)\2/gi,
    (_, attr: string, quote: string, relPath: string) =>
      `${attr}=${quote}${new URL(relPath, siteOrigin).toString()}${quote}`
  )
}

export async function GET(context: APIContext) {
  const siteOrigin = (
    context.site ?? new URL('https://bio.momohrowland.workers.dev')
  )
    .toString()
    .replace(/\/+$/, '')

  const feedUrl = `${siteOrigin}/rss.xml`
  const avatarUrl = `${siteOrigin}/images/avatar.jpg`
  const feedTitle = siteConfig.name
  const feedDescription =
    'Practical guides and honest opinions on software fundamentals, web development, AI agents, and career.'

  const [entries, unifiedPosts, renderers] = await Promise.all([
    getCollection('blog', ({ data }) => !data.draft),
    getAllPosts(),
    loadRenderers([getMDXRenderer()]),
  ])

  const container = await AstroContainer.create({ renderers })
  const entryById = new Map(entries.map((entry) => [entry.id, entry]))

  const sortedPosts = [...unifiedPosts].sort(
    (a, b) => b.pubDate.getTime() - a.pubDate.getTime()
  )

  const items: RSSFeedItem[] = await Promise.all(
    sortedPosts.map(async (post) => {
      const entry = entryById.get(post.id)
      const articleUrl = post.isExternal
        ? post.href
        : new URL(post.href, siteOrigin).toString()

      let contentHtml = ''
      let coverImageUrl = ''

      if (entry && !post.isExternal) {
        const { Content } = await render(entry)
        const renderedHtml = await container.renderToString(Content)
        const absoluteHtml = absolutizeHtmlUrls(renderedHtml, siteOrigin)

        const audioNudge = entry.data.audioUrl
          ? `<p><em>For the best experience, you can <a href="${escapeXml(articleUrl)}">read and listen to the audio version on my site</a>.</em></p>`
          : ''

        contentHtml = `${audioNudge}${absoluteHtml}`
        coverImageUrl = extractCoverImage(entry.body, entry.id, siteOrigin)
      } else {
        contentHtml = `<p>${escapeXml(post.description)}</p><p><a href="${escapeXml(articleUrl)}">Read the full story on Medium →</a></p>`
      }

      // Astro has no item-level updated field. Some readers use atom:updated
      // to detect edits without changing the GUID (which would duplicate items).
      const updatedDate = entry?.data.updatedDate ?? post.pubDate

      const customParts: string[] = [
        `<atom:updated>${updatedDate.toUTCString()}</atom:updated>`,
        `<dc:creator>${escapeXml(siteConfig.name)}</dc:creator>`,
      ]

      if (coverImageUrl) {
        const escapedCover = escapeXml(coverImageUrl)
        const mimeType = inferImageMimeType(coverImageUrl)
        customParts.push(
          `<media:content url="${escapedCover}" medium="image" />`,
          `<media:thumbnail url="${escapedCover}" />`,
          `<enclosure url="${escapedCover}" type="${mimeType}" length="0" />`
        )
      }

      return {
        title: post.title,
        pubDate: post.pubDate,
        description: post.description,
        link: articleUrl,
        author: `${siteConfig.email} (${siteConfig.name})`,
        categories: post.tags,
        content: contentHtml,
        customData: customParts.join(''),
      }
    })
  )

  return rss({
    title: feedTitle,
    description: feedDescription,
    site: siteOrigin,
    xmlns: {
      atom: 'http://www.w3.org/2005/Atom',
      content: 'http://purl.org/rss/1.0/modules/content/',
      media: 'http://search.yahoo.com/mrss/',
      dc: 'http://purl.org/dc/elements/1.1/',
    },
    items,
    customData: [
      `<language>en-us</language>`,
      `<lastBuildDate>${new Date().toUTCString()}</lastBuildDate>`,
      `<ttl>60</ttl>`,
      `<managingEditor>${escapeXml(siteConfig.email)} (${escapeXml(siteConfig.name)})</managingEditor>`,
      `<webMaster>${escapeXml(siteConfig.email)} (${escapeXml(siteConfig.name)})</webMaster>`,
      `<copyright>© ${new Date().getFullYear()} ${escapeXml(siteConfig.name)}. All rights reserved.</copyright>`,
      `<atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />`,
      `<image><url>${escapeXml(avatarUrl)}</url><title>${escapeXml(feedTitle)}</title><link>${escapeXml(siteOrigin)}</link></image>`,
    ].join(''),
  })
}
