import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { renderOgImage } from '@/lib/og'

export async function getStaticPaths() {
  const projects = await getCollection('projects')

  return projects.map((project) => ({
    params: { id: project.id },
    props: { project },
  }))
}

export const GET: APIRoute = async ({ props }) => {
  const { project } = props as Awaited<
    ReturnType<typeof getStaticPaths>
  >[number]['props']
  const { title, summary, category, year, stack } = project.data

  const png = await renderOgImage({
    title,
    description: summary,
    kicker: `Project · ${category}`,
    meta: [year, ...stack.slice(0, 3)].join(' · '),
  })

  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}
