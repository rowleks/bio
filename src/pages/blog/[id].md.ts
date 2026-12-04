import type { APIRoute, InferGetStaticPropsType } from 'astro'
import { getLocalBlogEntries } from '@/lib/blog'
import { readEntryMarkdown, textResponse } from '@/lib/markdown'
import { resolveSiteOrigin } from '@/lib/seo'

export const getStaticPaths = async () => {
  const posts = await getLocalBlogEntries()
  return posts.map((post) => ({
    params: { id: post.id },
    props: { post },
  }))
}

type Props = InferGetStaticPropsType<typeof getStaticPaths>

export const GET: APIRoute<Props> = async ({ props, site }) => {
  const siteOrigin = resolveSiteOrigin(site)
  const markdown = await readEntryMarkdown(
    props.post.filePath,
    props.post.id,
    siteOrigin
  )
  return textResponse(markdown)
}
