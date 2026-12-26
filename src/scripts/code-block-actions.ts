import { copyToClipboard } from '@/scripts/clipboard'

let globalListenersBound = false
let closeActiveMenu: (() => void) | null = null

function bindGlobalListeners(): void {
  if (globalListenersBound) return
  globalListenersBound = true

  document.addEventListener('click', (event) => {
    const target = event.target
    if (target instanceof Element && target.closest('.code-block-actions')) {
      return
    }
    closeActiveMenu?.()
  })

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeActiveMenu?.()
    }
  })

  document.addEventListener('astro:before-swap', () => {
    closeActiveMenu?.()
  })
}

/**
 * Attaches a single quiet monochrome actions button to every Shiki code block
 * inside `.mono-prose` containers. Opens a compact menu with Copy code and
 * Wrap/Unwrap lines options. Safe to re-run on `astro:page-load`.
 */
export function initCodeBlockActions(): void {
  const blocks = document.querySelectorAll<HTMLPreElement>(
    '.mono-prose pre.astro-code'
  )
  if (blocks.length === 0) return

  bindGlobalListeners()

  const menuItemClasses =
    'flex w-full cursor-pointer items-center gap-2 rounded-xs px-2.5 py-1.5 text-left font-mono text-xs text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink'

  for (const pre of blocks) {
    if (pre.dataset.actionsBound === 'true') continue
    pre.dataset.actionsBound = 'true'

    const existingWrapper = pre.closest<HTMLElement>('.code-block-wrapper')
    const header = existingWrapper?.classList.contains(
      'code-block-wrapper--titled'
    )
      ? existingWrapper.querySelector<HTMLElement>('.code-block-header')
      : null

    const trigger = document.createElement('button')
    trigger.type = 'button'
    trigger.title = 'Code actions'
    trigger.setAttribute('aria-label', 'Code block actions')
    trigger.setAttribute('aria-haspopup', 'menu')
    trigger.setAttribute('aria-expanded', 'false')
    trigger.className = header
      ? 'code-menu-trigger inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xs border border-hairline bg-surface text-ink-muted transition-colors duration-200 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink'
      : 'code-menu-trigger inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-xs border border-hairline bg-surface/95 text-ink-muted backdrop-blur-xs transition-colors duration-200 hover:border-hairline-strong hover:bg-surface-hover hover:text-ink'
    trigger.innerHTML = `
      <svg class="code-more-icon h-4 w-4" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <circle cx="3.5" cy="8" r="1.25"></circle>
        <circle cx="8" cy="8" r="1.25"></circle>
        <circle cx="12.5" cy="8" r="1.25"></circle>
      </svg>
      <svg class="code-check-icon h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true">
        <path d="M3.5 8.5L6.5 11.5L12.5 4.5"></path>
      </svg>
    `

    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    menu.hidden = true
    menu.className =
      'code-menu absolute top-full right-0 z-20 mt-1.5 min-w-36 rounded-xs border border-hairline bg-surface p-1 shadow-sm'

    const copyItem = document.createElement('button')
    copyItem.type = 'button'
    copyItem.setAttribute('role', 'menuitem')
    copyItem.className = menuItemClasses
    copyItem.innerHTML = `
      <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square" aria-hidden="true">
        <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="0.5"></rect>
        <path d="M10.5 3H3.5a.5.5 0 0 0-.5.5v7"></path>
      </svg>
      <span>Copy code</span>
    `

    const wrapItem = document.createElement('button')
    wrapItem.type = 'button'
    wrapItem.setAttribute('role', 'menuitemcheckbox')
    wrapItem.setAttribute('aria-checked', 'true')
    wrapItem.className = menuItemClasses
    wrapItem.innerHTML = `
      <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M2.5 4h11"></path>
        <path d="M2.5 8h8a2.25 2.25 0 0 1 0 4.5H7.75"></path>
        <path d="M9.25 10.75L7.5 12.5l1.75 1.75"></path>
        <path d="M2.5 12.5h2.75"></path>
      </svg>
      <span class="code-wrap-label">Unwrap lines</span>
    `

    const closeMenu = () => {
      menu.hidden = true
      trigger.setAttribute('aria-expanded', 'false')
      delete trigger.dataset.open
      if (closeActiveMenu === closeMenu) {
        closeActiveMenu = null
      }
    }

    const openMenu = () => {
      if (closeActiveMenu && closeActiveMenu !== closeMenu) {
        closeActiveMenu()
      }
      menu.hidden = false
      trigger.setAttribute('aria-expanded', 'true')
      trigger.dataset.open = 'true'
      closeActiveMenu = closeMenu
    }

    trigger.addEventListener('click', (event) => {
      event.stopPropagation()
      if (menu.hidden) {
        openMenu()
      } else {
        closeMenu()
      }
    })

    let resetTimer = 0
    copyItem.addEventListener('click', async () => {
      const code =
        pre.querySelector('code')?.textContent ?? pre.textContent ?? ''
      if (!code) return

      const copied = await copyToClipboard(code)
      closeMenu()
      if (!copied) return

      trigger.dataset.copied = 'true'
      trigger.title = 'Copied'
      trigger.setAttribute('aria-label', 'Copied to clipboard')
      window.clearTimeout(resetTimer)
      resetTimer = window.setTimeout(() => {
        delete trigger.dataset.copied
        trigger.title = 'Code actions'
        trigger.setAttribute('aria-label', 'Code block actions')
      }, 1500)
    })

    wrapItem.addEventListener('click', () => {
      const nextWrapped = pre.dataset.wrapped === 'false'
      for (const block of blocks) {
        if (nextWrapped) {
          delete block.dataset.wrapped
        } else {
          block.dataset.wrapped = 'false'
        }
      }
      const allWrapItems = document.querySelectorAll<HTMLButtonElement>(
        '.mono-prose .code-block-actions button[role="menuitemcheckbox"]'
      )
      for (const item of allWrapItems) {
        item.setAttribute('aria-checked', String(nextWrapped))
        const label = item.querySelector<HTMLSpanElement>('.code-wrap-label')
        if (label) {
          label.textContent = nextWrapped ? 'Unwrap lines' : 'Wrap lines'
        }
      }
      closeMenu()
    })

    menu.append(copyItem, wrapItem)

    const actions = document.createElement('div')
    actions.className = header
      ? 'code-block-actions relative shrink-0'
      : 'code-block-actions absolute top-2.5 right-2.5 z-10'
    actions.append(trigger, menu)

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
