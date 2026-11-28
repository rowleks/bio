import type { APIRoute } from 'astro'
import { renderOgImage } from '@/lib/og'
import { siteConfig } from '@/config/site'

export const GET: APIRoute = async () => {
  const png = await renderOgImage({
    title: siteConfig.headline,
    description: siteConfig.description,
    kicker: siteConfig.role,
    meta: siteConfig.location,
  })

  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}
