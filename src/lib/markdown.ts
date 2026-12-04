import { readFile } from 'node:fs/promises'

const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8'

/**
 * Builds a static Response for Markdown or plain-text agent endpoints.
 */
export function textResponse(
  body: string,
  contentType: string = MARKDOWN_CONTENT_TYPE
): Response {
  return new Response(body, {
    headers: {
      'Content-Type': contentType,
    },
  })
}

/**
 * Rewrites root-relative Markdown links and image paths (`](/...)`) to absolute URLs
 * so agents keep full context when reading Markdown outside the site.
 */
export function absolutizeMarkdownUrls(
  markdown: string,
  siteOrigin: string
): string {
  return markdown.replace(
    /\]\((\/(?!\/)[^)\s]*)/g,
    (_, relPath: string) => `](${new URL(relPath, siteOrigin).toString()}`
  )
}

/**
 * Reads an Astro content entry's source file from disk and absolutizes relative URLs.
 */
export async function readEntryMarkdown(
  filePath: string | undefined,
  id: string,
  siteOrigin: string
): Promise<string> {
  if (!filePath) {
    throw new Error(`Missing source file for content entry "${id}"`)
  }
  const raw = await readFile(filePath, 'utf8')
  return absolutizeMarkdownUrls(raw, siteOrigin)
}
