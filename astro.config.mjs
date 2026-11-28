import { defineConfig } from 'astro/config'
import tailwindcss from '@tailwindcss/vite'
import mdx from '@astrojs/mdx'
import sitemap from '@astrojs/sitemap'

export default defineConfig({
  site: 'https://bio.momohrowland.workers.dev',
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !page.includes('/admin/'),
    }),
  ],
  image: {
    domains: ['cdn-images-1.medium.com'],
  },
  markdown: {
    shikiConfig: {
      themes: {
        light: 'github-light-high-contrast',
        dark: 'github-dark-dimmed',
      },
      wrap: true,
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
})
