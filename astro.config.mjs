import { defineConfig } from 'astro/config'
import tailwindcss from '@tailwindcss/vite'
import mdx from '@astrojs/mdx'
import sitemap from '@astrojs/sitemap'
import {
  transformerMetaHighlight,
  transformerNotationDiff,
  transformerNotationHighlight,
} from '@shikijs/transformers'

/**
 * Adds subtle inline background styles onto Shiki diff & highlighted lines
 * so RSS readers (which strip external CSS) still render line changes.
 */
function transformerRssLineStyles() {
  return {
    name: 'rss-line-styles',
    code(hast) {
      for (const node of hast.children) {
        if (node.type !== 'element' || node.tagName !== 'span') continue
        const rawClass = node.properties?.class ?? node.properties?.className
        const classes = Array.isArray(rawClass)
          ? rawClass.map(String)
          : typeof rawClass === 'string'
            ? rawClass.split(/\s+/)
            : []

        const rawStyle =
          typeof node.properties.style === 'string'
            ? node.properties.style.trim()
            : ''
        const prefix =
          rawStyle && !rawStyle.endsWith(';') ? `${rawStyle};` : rawStyle

        if (classes.includes('add')) {
          node.properties.style = `${prefix}background-color:rgba(46,160,67,0.18);`
        } else if (classes.includes('remove')) {
          node.properties.style = `${prefix}background-color:rgba(248,81,73,0.18);`
        } else if (classes.includes('highlighted')) {
          node.properties.style = `${prefix}background-color:rgba(210,153,34,0.16);`
        }
      }
    },
  }
}

export default defineConfig({
  site: 'https://rowlandmomoh.com',
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !page.includes('/admin/') && !page.endsWith('/404/'),
    }),
  ],
  markdown: {
    shikiConfig: {
      themes: {
        light: 'github-light-high-contrast',
        dark: 'github-dark-dimmed',
      },
      wrap: true,
      transformers: [
        transformerNotationDiff(),
        transformerNotationHighlight(),
        transformerMetaHighlight(),
        transformerRssLineStyles(),
      ],
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
})
