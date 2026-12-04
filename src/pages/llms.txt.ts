import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { siteConfig } from '@/config/site'
import { getAllPosts } from '@/lib/blog'
import { textResponse } from '@/lib/markdown'
import { resolveSiteOrigin } from '@/lib/seo'

export const GET: APIRoute = async ({ site }) => {
  const siteOrigin = resolveSiteOrigin(site)

  const [projects, posts] = await Promise.all([
    getCollection('projects'),
    getAllPosts(),
  ])

  const sortedProjects = [...projects].sort(
    (a, b) => a.data.order - b.data.order
  )

  const lines: string[] = [
    `# ${siteConfig.name}`,
    '',
    `> ${siteConfig.description}`,
    '',
    '## Pages',
    '',
    `- [Home](${siteOrigin}/index.md): Introduction, work experience, selected projects, and recent articles.`,
    `- [About](${siteOrigin}/about/index.md): Background, education, certifications, tech stack, and contact links.`,
    `- [Projects](${siteOrigin}/projects/index.md): Full index of projects and case studies.`,
    `- [Articles](${siteOrigin}/blog/index.md): Full index of technical articles and essays.`,
    `- [RSS Feed](${siteOrigin}/rss.xml): RSS 2.0 feed with full article content.`,
  ]

  if (siteConfig.resumeUrl) {
    lines.push(
      `- [Resume](${new URL(siteConfig.resumeUrl, siteOrigin).toString()}): PDF resume.`
    )
  }

  lines.push('', '## Projects', '')
  for (const project of sortedProjects) {
    const mdUrl = `${siteOrigin}/projects/${project.id}.md`
    lines.push(`- [${project.data.title}](${mdUrl}): ${project.data.summary}`)
  }

  lines.push('', '## Articles', '')
  for (const post of posts) {
    const targetUrl = post.isExternal
      ? post.href
      : `${siteOrigin}/blog/${post.id}.md`
    lines.push(`- [${post.title}](${targetUrl}): ${post.description}`)
  }

  lines.push('', '## Profiles', '')
  for (const social of siteConfig.socials) {
    lines.push(`- [${social.label}](${social.href}): ${social.handle}`)
  }
  lines.push('')

  return textResponse(lines.join('\n'), 'text/plain; charset=utf-8')
}
