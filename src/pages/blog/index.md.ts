import type { APIRoute } from 'astro'
import { siteConfig } from '@/config/site'
import { formatDate, getAllPosts } from '@/lib/blog'
import { textResponse } from '@/lib/markdown'
import { resolveSiteOrigin } from '@/lib/seo'

export const GET: APIRoute = async ({ site }) => {
  const siteOrigin = resolveSiteOrigin(site)
  const posts = await getAllPosts()

  const lines: string[] = [
    `# Articles — ${siteConfig.name}`,
    '',
    `> Technical guides and essays on software fundamentals, web development, AI engineering, and career.`,
    '',
    `- HTML: ${siteOrigin}/blog/`,
    `- RSS: ${siteOrigin}/rss.xml`,
    `- Total articles: ${posts.length}`,
    '',
    '## All Articles',
    '',
    ...posts.map((post) => {
      const targetUrl = post.isExternal
        ? post.href
        : `${siteOrigin}/blog/${post.id}.md`
      const tags = post.tags.length > 0 ? ` [${post.tags.join(', ')}]` : ''
      return `- [${post.title}](${targetUrl}) (${formatDate(post.pubDate)}, ${post.readingTime})${tags} — ${post.description}`
    }),
    '',
  ]

  return textResponse(lines.join('\n'))
}
