import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { siteConfig } from '@/config/site'
import { textResponse } from '@/lib/markdown'
import { resolveSiteOrigin } from '@/lib/seo'

export const GET: APIRoute = async ({ site }) => {
  const siteOrigin = resolveSiteOrigin(site)
  const projects = (await getCollection('projects')).sort(
    (a, b) => a.data.order - b.data.order
  )

  const lines: string[] = [
    `# Projects — ${siteConfig.name}`,
    '',
    '> Featured full-stack web apps, Next.js UI builds, backend APIs, and coursework projects.',
    '',
    `- HTML: ${siteOrigin}/projects/`,
    `- Total projects: ${projects.length}`,
    '',
    '## All Projects',
    '',
    ...projects.map((project) => {
      const mdUrl = `${siteOrigin}/projects/${project.id}.md`
      const stack = project.data.stack.join(', ')
      return `- [${project.data.title}](${mdUrl}) (${project.data.year}, ${project.data.category}) — ${project.data.summary} Stack: ${stack}.`
    }),
    '',
  ]

  return textResponse(lines.join('\n'))
}
