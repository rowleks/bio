/**
 * Attaches a quiet monochrome copy button to every Shiki code block
 * inside `.mono-prose` containers. Safe to re-run on `astro:page-load`.
 */
export function initCodeCopy(): void {
  const blocks = document.querySelectorAll<HTMLPreElement>(
    '.mono-prose pre.astro-code'
  )
  if (blocks.length === 0) return

  for (const pre of blocks) {
    if (pre.dataset.copyBound === 'true') continue
    pre.dataset.copyBound = 'true'

    const wrapper = document.createElement('div')
    wrapper.className = 'code-block-wrapper relative'
    pre.parentNode?.insertBefore(wrapper, pre)
    wrapper.appendChild(pre)

    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = 'copy'
    button.setAttribute('aria-label', 'Copy code to clipboard')
    button.className =
      'code-copy-btn absolute top-2.5 right-2.5 z-10 cursor-pointer rounded-xs border border-hairline bg-surface/95 px-2 py-1 font-mono text-[11px] leading-none text-ink-muted backdrop-blur-xs transition-colors duration-200 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink'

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

      button.textContent = 'copied'
      button.dataset.copied = 'true'
      window.clearTimeout(resetTimer)
      resetTimer = window.setTimeout(() => {
        button.textContent = 'copy'
        delete button.dataset.copied
      }, 1800)
    })

    wrapper.appendChild(button)
  }
}
