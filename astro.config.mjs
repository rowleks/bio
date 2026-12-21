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
 * Handles `# [!code ++]` / `# [!code --]` inside YAML block scalars (e.g. `run: |`
 * in GitHub Actions workflows), where Shiki tokenizes the whole line as a string
 * so `transformerNotationDiff()` skips it.
 */
function transformerYamlScalarDiff() {
  const RE_TRAILING_DIFF = /\s*#\s*\[!code\s+(\+\+|--)\]\s*$/
  return {
    name: 'yaml-scalar-diff',
    code(code) {
      const lang = this.options.lang?.toLowerCase()
      if (lang !== 'yaml' && lang !== 'yml') return

      for (const line of code.children) {
        if (line.type !== 'element' || line.tagName !== 'span') continue
        const lastToken = line.children.at(-1)
        if (!lastToken || lastToken.type !== 'element') continue
        const textNode = lastToken.children?.at(-1)
        if (!textNode || textNode.type !== 'text') continue

        const match = RE_TRAILING_DIFF.exec(textNode.value)
        if (!match) continue

        textNode.value = textNode.value.slice(0, match.index)
        this.addClassToHast(
          line,
          match[1] === '++' ? ['diff', 'add'] : ['diff', 'remove']
        )
        this.addClassToHast(this.pre, 'has-diff')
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
        transformerYamlScalarDiff(),
        transformerNotationHighlight(),
        transformerNotationFocus(),
        transformerNotationErrorLevel(),
        transformerNotationWordHighlight(),
        transformerMetaHighlight(),
        transformerCommentClass(),
      ],
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
})
