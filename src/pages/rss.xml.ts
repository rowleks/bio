import rss, { type RSSFeedItem } from '@astrojs/rss'
import { getContainerRenderer as getMDXRenderer } from '@astrojs/mdx/container-renderer'
import type { APIContext } from 'astro'
import { experimental_AstroContainer as AstroContainer } from 'astro/container'
import { loadRenderers } from 'astro:container'
import { getCollection, render } from 'astro:content'
import { siteConfig } from '@/config/site'
import { getAllPosts } from '@/lib/blog'
import { extractFirstMarkdownImage, resolveSiteOrigin } from '@/lib/seo'

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function extractCoverImage(
  body: string | undefined,
  postId: string,
  siteOrigin: string
): string {
  return (
    extractFirstMarkdownImage(body, siteOrigin) ??
    new URL(`/og/blog/${postId}.png`, siteOrigin).toString()
  )
}

function absolutizeHtmlUrls(html: string, siteOrigin: string): string {
  return html.replace(
    /\b(href|src)=("|')(\/(?!\/)[^"']*)\2/gi,
    (_, attr: string, quote: string, relPath: string) =>
      `${attr}=${quote}${new URL(relPath, siteOrigin).toString()}${quote}`
  )
}

export async function GET(context: APIContext) {
  const siteOrigin = resolveSiteOrigin(context.site)

  const feedUrl = `${siteOrigin}/rss.xml`
  const avatarUrl = `${siteOrigin}/images/avatar.jpg`
  const feedTitle = siteConfig.name
  const feedDescription = siteConfig.rssDescription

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

      const updatedDate = entry?.data.updatedDate ?? post.pubDate

      const customParts: string[] = [
        `<atom:updated>${updatedDate.toUTCString()}</atom:updated>`,
        `<dc:creator>${escapeXml(siteConfig.name)}</dc:creator>`,
      ]

      if (coverImageUrl) {
        const escapedCover = escapeXml(coverImageUrl)
        customParts.push(`<media:thumbnail url="${escapedCover}" />`)
      }

      return {
        title: post.title,
        pubDate: post.pubDate,
        description: post.description,
        link: articleUrl,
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
      `<atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />`,
      `<image><url>${escapeXml(avatarUrl)}</url><title>${escapeXml(feedTitle)}</title><link>${escapeXml(siteOrigin)}</link></image>`,
    ].join(''),
  })
}
