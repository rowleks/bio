import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const root = process.cwd()
const require = createRequire(path.join(root, 'package.json'))
const { __unstable__loadDesignSystem } = require('tailwindcss')

const cssPath = path.join(root, 'src/styles/global.css')
const css = fs.readFileSync(cssPath, 'utf8')

const ds = await __unstable__loadDesignSystem(css, {
  base: path.dirname(cssPath),
  loadStylesheet: async (id, base) => {
    const resolved =
      id === 'tailwindcss'
        ? path.join(root, 'node_modules/tailwindcss/index.css')
        : require.resolve(id, { paths: [base, root] })
    return {
      path: resolved,
      base: path.dirname(resolved),
      content: fs.readFileSync(resolved, 'utf8'),
    }
  },
  loadModule: async (id, base) => {
    const resolved = require.resolve(id, { paths: [base, root] })
    const mod = await import(
      resolved.startsWith('/')
        ? resolved
        : `file:///${resolved.replace(/\\/g, '/')}`
    )
    return {
      path: resolved,
      base: path.dirname(resolved),
      module: mod.default ?? mod,
    }
  },
})

function walk(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(full))
    else if (/\.(astro|tsx|ts|jsx|js|mdx|md|html|css)$/.test(entry.name))
      out.push(full)
  }
  return out
}

function lineAt(text, offset) {
  return text.slice(0, offset).split(/\r?\n/).length
}

const files = walk(path.join(root, 'src'))
const warnings = []

for (const file of files) {
  const content = fs.readFileSync(file, 'utf8')
  const rel = path.relative(root, file).replace(/\\/g, '/')

  const sources = []

  if (file.endsWith('.css')) {
    for (const m of content.matchAll(/@apply\s+([^;]+);/g)) {
      sources.push({ text: m[1], offset: m.index })
    }
  } else {
    // Match class="..." / class='...' / class={`...`} (including multi-line)
    for (const m of content.matchAll(
      /class(?:Name)?\s*=\s*(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/gs
    )) {
      const value = m[1] ?? m[2] ?? m[3] ?? ''
      sources.push({ text: value, offset: m.index })
    }
    // Match string literals inside class:list={...}
    for (const m of content.matchAll(/class:list\s*=\s*\{([\s\S]*?)\}/g)) {
      for (const s of m[1].matchAll(/["'`]([^"'`]+)["'`]/g)) {
        sources.push({ text: s[1], offset: m.index + s.index })
      }
    }
  }

  for (const { text, offset } of sources) {
    // Strip template interpolations ${...} before tokenizing
    const cleaned = text.replace(/\$\{[^}]*\}/g, ' ')
    const tokens = cleaned.trim().split(/\s+/).filter(Boolean)
    if (!tokens.length) continue
    const canonical = ds.canonicalizeCandidates(tokens, { rem: 16 })
    const line = lineAt(content, offset)
    tokens.forEach((tok, i) => {
      if (canonical[i] && canonical[i] !== tok) {
        warnings.push(`${rel}:${line}: ${tok} -> ${canonical[i]}`)
      }
    })
  }
}

if (warnings.length > 0) {
  console.error('Tailwind CSS canonical class suggestions found:')
  for (const w of warnings) console.error(`  ${w}`)
  process.exit(1)
}

console.log('No Tailwind CSS canonical class suggestions found.')
