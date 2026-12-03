/**
 * Attaches a quiet monochrome copy button to every Shiki code block
 * inside `.mono-prose` containers. Safe to re-run on `astro:page-load`.
 */
export function initCodeCopy(): void {
  const blocks = document.querySelectorAll<HTMLPreElement>(
    '.mono-prose pre.astro-code'
  )
  if (blocks.length === 0) return

  const baseButtonClasses =
    'code-copy-btn inline-flex cursor-pointer items-center justify-center rounded-xs border border-hairline text-ink-muted transition-colors duration-200 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink'

  for (const pre of blocks) {
    if (pre.dataset.copyBound === 'true') continue
    pre.dataset.copyBound = 'true'

    const existingWrapper = pre.closest<HTMLElement>('.code-block-wrapper')
    const header = existingWrapper?.classList.contains(
      'code-block-wrapper--titled'
    )
      ? existingWrapper.querySelector<HTMLElement>('.code-block-header')
      : null

    const button = document.createElement('button')
    button.type = 'button'
    button.title = 'Copy code'
    button.setAttribute('aria-label', 'Copy code to clipboard')
    button.className = header
      ? `${baseButtonClasses} h-7 w-7 shrink-0 bg-surface`
      : `${baseButtonClasses} absolute top-2.5 right-2.5 z-10 h-8 w-8 bg-surface/95 backdrop-blur-xs`
    button.innerHTML = `
      <svg class="code-copy-icon h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square" aria-hidden="true">
        <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="0.5"></rect>
        <path d="M10.5 3H3.5a.5.5 0 0 0-.5.5v7"></path>
      </svg>
      <svg class="code-check-icon h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true">
        <path d="M3.5 8.5L6.5 11.5L12.5 4.5"></path>
      </svg>
    `

    let resetTimer = 0
    button.addEventListener('click', async () => {
      const code =
        pre.querySelector('code')?.textContent ?? pre.textContent ?? ''
      if (!code) return

      try {
        await navigator.clipboard.writeText(code)
      } catch {
        const textarea = document.createElement('textarea')
        textarea.value = code
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        document.execCommand('copy')
        textarea.remove()
      }

      button.dataset.copied = 'true'
      button.title = 'Copied'
      button.setAttribute('aria-label', 'Copied to clipboard')
      window.clearTimeout(resetTimer)
      resetTimer = window.setTimeout(() => {
        delete button.dataset.copied
        button.title = 'Copy code'
        button.setAttribute('aria-label', 'Copy code to clipboard')
      }, 1800)
    })

    if (header) {
      header.appendChild(button)
    } else if (existingWrapper) {
      existingWrapper.appendChild(button)
    } else {
      const wrapper = document.createElement('div')
      wrapper.className = 'code-block-wrapper relative'
      pre.parentNode?.insertBefore(wrapper, pre)
      wrapper.appendChild(pre)
      wrapper.appendChild(button)
    }
  }
}
