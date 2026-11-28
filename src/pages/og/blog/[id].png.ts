import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { formatDate } from '@/lib/blog'
import { renderOgImage } from '@/lib/og'

export async function getStaticPaths() {
  const localPosts = await getCollection(
    'blog',
    ({ data }) => !data.draft && !(data.source === 'medium' && data.externalUrl)
  )

  return localPosts.map((post) => ({
    params: { id: post.id },
    props: { post },
  }))
}

export const GET: APIRoute = async ({ props }) => {
  const { post } = props as Awaited<
    ReturnType<typeof getStaticPaths>
  >[number]['props']
  const { title, description, pubDate, readingTime, tags } = post.data

  const png = await renderOgImage({
    title,
    description,
    kicker: `Writing · ${readingTime}`,
    meta: [formatDate(pubDate, 'short'), ...tags.slice(0, 3)].join(' · '),
  })

  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}
