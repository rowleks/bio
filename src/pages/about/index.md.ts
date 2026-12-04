import type { APIRoute } from 'astro'
import { getEntry } from 'astro:content'
import { siteConfig } from '@/config/site'
import { textResponse } from '@/lib/markdown'
import { resolveSiteOrigin } from '@/lib/seo'

export const GET: APIRoute = async ({ site }) => {
  const siteOrigin = resolveSiteOrigin(site)
  const vetdraftEntry = await getEntry('projects', 'vetdraft')
  const vetdraftUrl =
    vetdraftEntry?.data.liveUrl ?? 'https://vetdraft-orcin.vercel.app/'

  const lines: string[] = [
    `# About ${siteConfig.name}`,
    '',
    `> ${siteConfig.role} based in ${siteConfig.location}.`,
    '',
    `I’m ${siteConfig.name}, a software developer and writer living in ${siteConfig.location}. After studying Mathematics Education at Kogi State University, I taught myself software development and later enrolled at Brigham Young University-Idaho for a B.Sc. in Software Development.`,
    '',
    `I focus on strong software fundamentals so I can stay in control when working with AI coding tools and keep real taste and judgment in what I build. Lately, I’ve been building [Vetdraft](${vetdraftUrl}) to help writers take articles from rough draft to published post in one place.`,
    '',
    '## Education',
    '',
    ...siteConfig.education.map(
      (edu) =>
        `- **${edu.degree}** — ${edu.institution} (${edu.period})${edu.note ? ` · ${edu.note}` : ''}`
    ),
    '',
    '## Certifications',
    '',
    ...siteConfig.certifications.map((cert) =>
      cert.verifyUrl
        ? `- [${cert.title}](${cert.verifyUrl}) — ${cert.issuer}`
        : `- ${cert.title} — ${cert.issuer}`
    ),
    '',
    '## Tech Stack',
    '',
    ...siteConfig.techStack.map(
      (group) => `- **${group.category}:** ${group.items.join(', ')}`
    ),
    '',
    '## Connect',
    '',
    ...(siteConfig.resumeUrl
      ? [`- Resume: ${new URL(siteConfig.resumeUrl, siteOrigin).toString()}`]
      : []),
    ...siteConfig.socials.map((social) => `- ${social.label}: ${social.href}`),
    '',
  ]

  return textResponse(lines.join('\n'))
}
