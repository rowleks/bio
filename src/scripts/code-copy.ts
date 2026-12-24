import { copyToClipboard } from '@/scripts/clipboard'

/**
 * Attaches quiet monochrome wrap and copy buttons to every Shiki code block
 * inside `.mono-prose` containers. Safe to re-run on `astro:page-load`.
 */
export function initCodeCopy(): void {
  const blocks = document.querySelectorAll<HTMLPreElement>(
    '.mono-prose pre.astro-code'
  )
  if (blocks.length === 0) return

  const baseButtonClasses =
    'inline-flex cursor-pointer items-center justify-center rounded-xs border border-hairline text-ink-muted transition-colors duration-200 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink'

  for (const pre of blocks) {
    if (pre.dataset.copyBound === 'true') continue
    pre.dataset.copyBound = 'true'

    const existingWrapper = pre.closest<HTMLElement>('.code-block-wrapper')
    const header = existingWrapper?.classList.contains(
      'code-block-wrapper--titled'
    )
      ? existingWrapper.querySelector<HTMLElement>('.code-block-header')
      : null

    const sizeClasses = header
      ? 'h-7 w-7 shrink-0 bg-surface'
      : 'h-8 w-8 bg-surface/95 backdrop-blur-xs'

    const wrapButton = document.createElement('button')
    wrapButton.type = 'button'
    wrapButton.title = 'Unwrap lines'
    wrapButton.setAttribute('aria-label', 'Unwrap code lines')
    wrapButton.setAttribute('aria-pressed', 'true')
    wrapButton.className = `code-wrap-btn ${baseButtonClasses} ${sizeClasses}`
    wrapButton.innerHTML = `
      <svg class="code-wrap-icon h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M2.5 4h11"></path>
        <path d="M2.5 8h8a2.25 2.25 0 0 1 0 4.5H7.75"></path>
        <path d="M9.25 10.75L7.5 12.5l1.75 1.75"></path>
        <path d="M2.5 12.5h2.75"></path>
      </svg>
    `

    wrapButton.addEventListener('click', () => {
      const currentlyWrapped = pre.dataset.wrapped !== 'false'
      if (currentlyWrapped) {
        pre.dataset.wrapped = 'false'
        wrapButton.dataset.wrapped = 'false'
        wrapButton.title = 'Wrap lines'
        wrapButton.setAttribute('aria-label', 'Wrap code lines')
        wrapButton.setAttribute('aria-pressed', 'false')
      } else {
        delete pre.dataset.wrapped
        delete wrapButton.dataset.wrapped
        wrapButton.title = 'Unwrap lines'
        wrapButton.setAttribute('aria-label', 'Unwrap code lines')
        wrapButton.setAttribute('aria-pressed', 'true')
      }
    })

    const copyButton = document.createElement('button')
    copyButton.type = 'button'
    copyButton.title = 'Copy code'
    copyButton.setAttribute('aria-label', 'Copy code to clipboard')
    copyButton.className = `code-copy-btn ${baseButtonClasses} ${sizeClasses}`
    copyButton.innerHTML = `
      <svg class="code-copy-icon h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square" aria-hidden="true">
        <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="0.5"></rect>
        <path d="M10.5 3H3.5a.5.5 0 0 0-.5.5v7"></path>
      </svg>
      <svg class="code-check-icon h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true">
        <path d="M3.5 8.5L6.5 11.5L12.5 4.5"></path>
      </svg>
    `

    let resetTimer = 0
    copyButton.addEventListener('click', async () => {
      const code =
        pre.querySelector('code')?.textContent ?? pre.textContent ?? ''
      if (!code) return

      const copied = await copyToClipboard(code)
      if (!copied) return

      copyButton.dataset.copied = 'true'
      copyButton.title = 'Copied'
      copyButton.setAttribute('aria-label', 'Copied to clipboard')
      window.clearTimeout(resetTimer)
      resetTimer = window.setTimeout(() => {
        delete copyButton.dataset.copied
        copyButton.title = 'Copy code'
        copyButton.setAttribute('aria-label', 'Copy code to clipboard')
      }, 1800)
    })

    const actions = document.createElement('div')
    actions.className = header
      ? 'code-block-actions flex shrink-0 items-center gap-1.5'
      : 'code-block-actions absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5'
    actions.append(wrapButton, copyButton)

    if (header) {
      header.appendChild(actions)
    } else if (existingWrapper) {
      existingWrapper.appendChild(actions)
    } else {
      const wrapper = document.createElement('div')
      wrapper.className = 'code-block-wrapper relative'
      pre.parentNode?.insertBefore(wrapper, pre)
      wrapper.append(pre, actions)
    }
  }
}
