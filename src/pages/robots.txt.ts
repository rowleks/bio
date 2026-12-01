import type { APIRoute } from 'astro'
import { resolveSiteOrigin } from '@/lib/seo'

export const GET: APIRoute = ({ site }) => {
  const siteOrigin = resolveSiteOrigin(site)

  const body = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin/',
    '',
    `Sitemap: ${siteOrigin}/sitemap-index.xml`,
    '',
  ].join('\n')

  return new Response(body, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  })
}
