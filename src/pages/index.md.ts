import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { siteConfig } from '@/config/site'
import { getAllPosts } from '@/lib/blog'
import { textResponse } from '@/lib/markdown'
import { resolveSiteOrigin } from '@/lib/seo'

export const GET: APIRoute = async ({ site }) => {
  const siteOrigin = resolveSiteOrigin(site)

  const allProjects = (await getCollection('projects')).sort(
    (a, b) => a.data.order - b.data.order
  )
  const flaggedProjects = allProjects.filter((p) => p.data.featured)
  const featuredProjects =
    flaggedProjects.length > 0 ? flaggedProjects : allProjects.slice(0, 4)

  const allPosts = await getAllPosts()
  const flaggedPosts = allPosts.filter((p) => p.featured)
  const recentPosts =
    flaggedPosts.length > 0 ? flaggedPosts : allPosts.slice(0, 5)

  const lines: string[] = [
    `# ${siteConfig.name}`,
    '',
    `> ${siteConfig.headline}`,
    '',
    siteConfig.aboutStatement,
    '',
    `- Role: ${siteConfig.role}`,
    `- Location: ${siteConfig.location}`,
    `- Website: ${siteOrigin}/`,
    `- About: ${siteOrigin}/about/index.md`,
    `- Projects: ${siteOrigin}/projects/index.md`,
    `- Articles: ${siteOrigin}/blog/index.md`,
    `- RSS: ${siteOrigin}/rss.xml`,
    `- llms.txt: ${siteOrigin}/llms.txt`,
  ]

  if (siteConfig.resumeUrl) {
    lines.push(
      `- Resume: ${new URL(siteConfig.resumeUrl, siteOrigin).toString()}`
    )
  }

  lines.push('', '## Experience', '')
  for (const item of siteConfig.experience) {
    lines.push(`### ${item.company} — ${item.role} (${item.period})`)
    if (item.summary) lines.push('', item.summary)
    if (item.highlights?.length) {
      lines.push('')
      for (const highlight of item.highlights) {
        lines.push(`- ${highlight}`)
      }
    }
    lines.push('')
  }

  lines.push('## Selected Work', '')
  for (const project of featuredProjects) {
    const mdUrl = `${siteOrigin}/projects/${project.id}.md`
    lines.push(
      `- [${project.data.title}](${mdUrl}) (${project.data.year}): ${project.data.summary}`
    )
  }

  lines.push('', '## Recent Articles', '')
  for (const post of recentPosts) {
    const targetUrl = post.isExternal
      ? post.href
      : `${siteOrigin}/blog/${post.id}.md`
    lines.push(`- [${post.title}](${targetUrl}): ${post.description}`)
  }

  lines.push('', '## Connect', '')
  for (const social of siteConfig.socials) {
    lines.push(`- ${social.label}: ${social.href}`)
  }
  lines.push('')

  return textResponse(lines.join('\n'))
}
