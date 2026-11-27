/**
 * Calm IntersectionObserver reveal controller.
 * Re-initializes cleanly on Astro ClientRouter page loads.
 */
let activeObserver: IntersectionObserver | null = null
let hasPlayedHeroReveal = false

export function initReveal(): void {
  if (activeObserver) {
    activeObserver.disconnect()
    activeObserver = null
  }

  const elements = Array.from(
    document.querySelectorAll<HTMLElement>('[data-reveal]')
  )
  if (elements.length === 0) return

  const prefersReducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  ).matches
  if (prefersReducedMotion || !('IntersectionObserver' in window)) {
    for (const el of elements) {
      el.dataset.revealed = 'true'
    }
    return
  }

  document.documentElement.classList.add('reveal-enabled')

  activeObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const target = entry.target as HTMLElement
        target.dataset.revealed = 'true'
        activeObserver?.unobserve(target)
      }
    },
    {
      rootMargin: '0px 0px -6% 0px',
      threshold: 0.06,
    }
  )

  const heroElements: HTMLElement[] = []

  for (const el of elements) {
    if (el.dataset.revealed === 'true') continue
    if (el.dataset.reveal?.startsWith('hero')) {
      heroElements.push(el)
      continue
    }
    activeObserver.observe(el)
  }

  if (heroElements.length > 0) {
    if (hasPlayedHeroReveal) {
      for (const el of heroElements) {
        el.style.transition = 'none'
        el.dataset.revealed = 'true'
      }
    } else {
      hasPlayedHeroReveal = true
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          for (const el of heroElements) {
            el.dataset.revealed = 'true'
          }
        })
      })
    }
  }
}
