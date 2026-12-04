import type { APIRoute, InferGetStaticPropsType } from 'astro'
import { getCollection } from 'astro:content'
import { readEntryMarkdown, textResponse } from '@/lib/markdown'
import { resolveSiteOrigin } from '@/lib/seo'

export const getStaticPaths = async () => {
  const projects = await getCollection('projects')
  return projects.map((project) => ({
    params: { id: project.id },
    props: { project },
  }))
}

type Props = InferGetStaticPropsType<typeof getStaticPaths>

export const GET: APIRoute<Props> = async ({ props, site }) => {
  const siteOrigin = resolveSiteOrigin(site)
  const markdown = await readEntryMarkdown(
    props.project.filePath,
    props.project.id,
    siteOrigin
  )
  return textResponse(markdown)
}
