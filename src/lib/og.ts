import fs from 'node:fs/promises'
import path from 'node:path'
import satori from 'satori'
import { Resvg } from '@resvg/resvg-js'
import { siteConfig } from '@/config/site'

export interface OgImageOptions {
  title: string
  description?: string
  kicker?: string
  meta?: string
}

interface LoadedFonts {
  interRegular: Buffer
  interBold: Buffer
  monoRegular: Buffer
  monoBold: Buffer
}

let cachedFonts: Promise<LoadedFonts> | null = null

function loadFonts(): Promise<LoadedFonts> {
  if (cachedFonts) return cachedFonts

  const root = process.cwd()
  const interDir = path.join(
    root,
    'node_modules',
    '@fontsource',
    'inter',
    'files'
  )
  const monoDir = path.join(
    root,
    'node_modules',
    '@fontsource',
    'jetbrains-mono',
    'files'
  )

  cachedFonts = Promise.all([
    fs.readFile(path.join(interDir, 'inter-latin-400-normal.woff')),
    fs.readFile(path.join(interDir, 'inter-latin-700-normal.woff')),
    fs.readFile(path.join(monoDir, 'jetbrains-mono-latin-400-normal.woff')),
    fs.readFile(path.join(monoDir, 'jetbrains-mono-latin-700-normal.woff')),
  ]).then(([interRegular, interBold, monoRegular, monoBold]) => ({
    interRegular,
    interBold,
    monoRegular,
    monoBold,
  }))

  return cachedFonts
}

function truncateText(text: string, maxLength: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLength) return clean
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`
}

export async function renderOgImage(
  options: OgImageOptions
): Promise<Uint8Array> {
  const fonts = await loadFonts()
  const title = truncateText(options.title, 110)
  const description = options.description
    ? truncateText(options.description, 170)
    : ''
  const kicker = options.kicker ?? siteConfig.role
  const meta = options.meta ?? ''

  const titleFontSize = title.length > 72 ? 44 : title.length > 48 ? 52 : 60

  const svg = await satori(
    {
      type: 'div',
      props: {
        style: {
          width: '1200px',
          height: '630px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#000000',
          color: '#ffffff',
          padding: '56px 64px',
          fontFamily: 'Inter',
        },
        children: [
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
              },
              children: [
                {
                  type: 'div',
                  props: {
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      fontFamily: 'JetBrains Mono',
                      fontSize: '22px',
                      fontWeight: 700,
                      letterSpacing: '-0.02em',
                      color: '#ffffff',
                    },
                    children: [
                      {
                        type: 'span',
                        props: {
                          style: { color: '#737373', marginRight: '4px' },
                          children: '>',
                        },
                      },
                      {
                        type: 'span',
                        props: {
                          style: { color: '#737373', marginRight: '10px' },
                          children: '_',
                        },
                      },
                      {
                        type: 'span',
                        props: {
                          children: 'rolex',
                        },
                      },
                    ],
                  },
                },
                {
                  type: 'div',
                  props: {
                    style: {
                      fontFamily: 'JetBrains Mono',
                      fontSize: '16px',
                      fontWeight: 400,
                      color: '#a3a3a3',
                      border: '1px solid #2a2a2a',
                      backgroundColor: '#0d0d0d',
                      padding: '8px 14px',
                      borderRadius: '2px',
                    },
                    children: kicker,
                  },
                },
              ],
            },
          },
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: '20px',
                marginTop: '12px',
                marginBottom: '12px',
              },
              children: [
                {
                  type: 'div',
                  props: {
                    style: {
                      fontSize: `${titleFontSize}px`,
                      fontWeight: 700,
                      lineHeight: 1.12,
                      letterSpacing: '-0.035em',
                      color: '#ffffff',
                    },
                    children: title,
                  },
                },
                ...(description
                  ? [
                      {
                        type: 'div',
                        props: {
                          style: {
                            fontSize: '24px',
                            fontWeight: 400,
                            lineHeight: 1.45,
                            color: '#a3a3a3',
                            maxWidth: '980px',
                          },
                          children: description,
                        },
                      },
                    ]
                  : []),
              ],
            },
          },
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderTop: '1px solid #262626',
                paddingTop: '24px',
                width: '100%',
              },
              children: [
                {
                  type: 'div',
                  props: {
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      fontSize: '18px',
                      fontWeight: 700,
                      color: '#e5e5e5',
                    },
                    children: siteConfig.name,
                  },
                },
                {
                  type: 'div',
                  props: {
                    style: {
                      fontFamily: 'JetBrains Mono',
                      fontSize: '16px',
                      fontWeight: 400,
                      color: '#737373',
                    },
                    children: meta || siteConfig.location,
                  },
                },
              ],
            },
          },
        ],
      },
    } as Parameters<typeof satori>[0],
    {
      width: 1200,
      height: 630,
      fonts: [
        {
          name: 'Inter',
          data: fonts.interRegular,
          weight: 400,
          style: 'normal',
        },
        {
          name: 'Inter',
          data: fonts.interBold,
          weight: 700,
          style: 'normal',
        },
        {
          name: 'JetBrains Mono',
          data: fonts.monoRegular,
          weight: 400,
          style: 'normal',
        },
        {
          name: 'JetBrains Mono',
          data: fonts.monoBold,
          weight: 700,
          style: 'normal',
        },
      ],
    }
  )

  const resvg = new Resvg(svg, {
    fitTo: {
      mode: 'width',
      value: 1200,
    },
  })
  return resvg.render().asPng()
}
