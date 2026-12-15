import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'
import { BLOG_TAGS } from '@/lib/tags'

const httpUrl = z.url().refine((value) => {
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}, 'URL must use http or https protocol')

const httpsUrl = z.url().refine((value) => {
  try {
    const { protocol } = new URL(value)
    return protocol === 'https:'
  } catch {
    return false
  }
}, 'URL must use https protocol')

const projects = defineCollection({
  loader: glob({
    pattern: '**/[^_]*.{md,mdx}',
    base: './src/content/projects',
  }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      summary: z.string(),
      year: z.string(),
      role: z.string(),
      category: z.string(),
      group: z
        .enum(['featured', 'design-builds', 'coursework', 'frontend-mentor'])
        .default('featured'),
      stack: z.array(z.string()),
      coverImage: image(),
      coverAlt: z.string(),
      liveUrl: httpUrl.optional(),
      repoUrl: httpUrl.optional(),
      featured: z.boolean().default(false),
      order: z.number().default(99),
    }),
})

const blog = defineCollection({
  loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    seoTitle: z.string().optional(),
    description: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    tags: z.array(z.enum(BLOG_TAGS)).default([]),
    readingTime: z.string().default('4 min read'),
    featured: z.boolean().default(false),
    source: z.enum(['local', 'medium']).default('local'),
    externalUrl: httpUrl.optional(),
    canonicalUrl: httpUrl.optional(),
    audioUrl: httpsUrl.optional(),
    audioDuration: z.string().optional(),
    series: z
      .object({
        name: z.string(),
        order: z.number(),
      })
      .optional(),
    draft: z.boolean().default(false),
  }),
})

export const collections = { projects, blog }
