import { defineConfig } from 'astro/config'
import tailwindcss from '@tailwindcss/vite'
import mdx from '@astrojs/mdx'
import sitemap from '@astrojs/sitemap'
import {
  transformerMetaHighlight,
  transformerNotationDiff,
  transformerNotationErrorLevel,
  transformerNotationFocus,
  transformerNotationHighlight,
  transformerNotationWordHighlight,
} from '@shikijs/transformers'

/**
 * Extracts `title="..."` from code fence metadata and wraps `<pre>` in a
 * build-time `.code-block-wrapper--titled` with a `.code-block-header` bar
 * so titled blocks render with zero CLS and no client-side `<pre>` reparenting.
 */
function transformerCodeTitle() {
  return {
    name: 'code-title',
    root(hast) {
      const pre = hast.children.find(
        (node) => node.type === 'element' && node.tagName === 'pre'
      )
      if (!pre) return

      const rawMeta = this.options.meta?.__raw
      const match =
        typeof rawMeta === 'string'
          ? rawMeta.match(/\btitle=(?:"([^"]+)"|'([^']+)')/)
          : null
      const title = match?.[1] ?? match?.[2]

      if (!title) {
        hast.children = [
          {
            type: 'element',
            tagName: 'div',
            properties: {
              className: ['code-block-wrapper', 'relative'],
            },
            children: [pre],
          },
        ]
        return
      }

      pre.properties['data-title'] = title

      hast.children = [
        {
          type: 'element',
          tagName: 'div',
          properties: {
            className: [
              'code-block-wrapper',
              'code-block-wrapper--titled',
              'relative',
            ],
          },
          children: [
            {
              type: 'element',
              tagName: 'div',
              properties: {
                className: [
                  'code-block-header',
                  'flex',
                  'items-center',
                  'justify-between',
                  'gap-3',
                  'rounded-t-sm',
                  'border',
                  'border-hairline',
                  'bg-surface',
                  'px-3.5',
                  'py-2',
                ],
              },
              children: [
                {
                  type: 'element',
                  tagName: 'span',
                  properties: {
                    className: [
                      'truncate',
                      'font-mono',
                      'text-xs',
                      'text-ink-muted',
                    ],
                  },
                  children: [{ type: 'text', value: title }],
                },
              ],
            },
            pre,
          ],
        },
      ]
    },
  }
}

/**
 * Marks Shiki comment token spans with `.shiki-comment` at build time so CSS
 * doesn't need `[style*=...]` attribute selectors on every token.
 * Coupled to `github-light-high-contrast` (#66707B / #6e7781) and `github-dark-dimmed` (#768390).
 */
function transformerCommentClass() {
  return {
    name: 'comment-class',
    span(node) {
      const style = node.properties?.style
      if (typeof style !== 'string') return
      const lower = style.toLowerCase()
      if (
        lower.includes('#66707b') ||
        lower.includes('#6e7781') ||
        lower.includes('#768390')
      ) {
        const cls = node.properties.className
        if (Array.isArray(cls)) {
          cls.push('shiki-comment')
        } else {
          node.properties.className = ['shiki-comment']
        }
      }
    },
  }
}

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
          node.properties.style = `${prefix}background-color:rgba(248,81,73,0.12);`
        } else if (classes.includes('error')) {
          node.properties.style = `${prefix}background-color:rgba(239,68,68,0.25);`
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
        transformerCodeTitle(),
        transformerNotationDiff(),
        transformerNotationHighlight(),
        transformerNotationFocus(),
        transformerNotationErrorLevel(),
        transformerNotationWordHighlight(),
        transformerMetaHighlight(),
        transformerCommentClass(),
        transformerRssLineStyles(),
      ],
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
})
