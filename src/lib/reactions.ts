export const REACTIONS = [
  {
    id: 'like',
    label: 'Like',
    path: 'M5.5 7.5V13.5H3a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1h2.5Zm0 0 2.3-4.6a1.1 1.1 0 0 1 2 .5v2.6h2.7a1.2 1.2 0 0 1 1.2 1.4l-.8 4.8a1.2 1.2 0 0 1-1.2 1H5.5',
  },
  {
    id: 'love',
    label: 'Love',
    path: 'M8 13.5s-5.5-3.4-5.5-7.2A3.1 3.1 0 0 1 8 4.4a3.1 3.1 0 0 1 5.5 1.9c0 3.8-5.5 7.2-5.5 7.2Z',
  },
  {
    id: 'insightful',
    label: 'Insightful',
    path: 'M6 12h4M6.5 14h3M8 2a4 4 0 0 0-2.5 7.1c.5.4.8 1 .8 1.6v.3h3.4v-.3c0-.6.3-1.2.8-1.6A4 4 0 0 0 8 2Z',
  },
  {
    id: 'fire',
    label: 'Fire',
    path: 'M8.5 1.8c.4 2.2-1 3.3-1 3.3s-.7-.9-.6-2.1C4.7 4.4 3.5 6.8 3.5 9a4.5 4.5 0 0 0 9 0c0-2.8-1.8-5.6-4-7.2Z',
  },
] as const

export type ReactionId = (typeof REACTIONS)[number]['id']

export function emptyReactionCounts(
  initial?: Record<string, number>
): Record<string, number> {
  return {
    like: 0,
    love: 0,
    insightful: 0,
    fire: 0,
    ...(initial ?? {}),
  }
}

export function getSavedReactions(storageKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(storageKey)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return new Set(Array.isArray(parsed) ? parsed.map(String) : [])
  } catch {
    return new Set()
  }
}

export function saveReactions(storageKey: string, set: Set<string>): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(Array.from(set)))
  } catch {
    // ignore storage errors
  }
}

export function createReactionSvg(
  pathD: string,
  sizeClass = 'h-3.5 w-3.5'
): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '1.4')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('class', `reaction-icon ${sizeClass}`)

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', pathD)
  svg.appendChild(path)
  return svg
}

export function triggerReactionPop(btn: HTMLButtonElement): void {
  btn.removeAttribute('data-pop')
  window.requestAnimationFrame(() => {
    btn.setAttribute('data-pop', 'true')
  })
}

export async function toggleReactionVote(options: {
  btn: HTMLButtonElement
  id: string
  activeSet: Set<string>
  counts: Record<string, number>
  storageKey: string
  endpoint: string
  payload: Record<string, unknown>
  inflight: Set<string>
  onSync: () => void
  onServerUpdate?: (reactions: Record<string, number>) => void
  isDestroyed?: () => boolean
}): Promise<void> {
  const {
    btn,
    id,
    activeSet,
    counts,
    storageKey,
    endpoint,
    payload,
    inflight,
    onSync,
    onServerUpdate,
    isDestroyed,
  } = options

  if (inflight.has(id)) return
  inflight.add(id)

  const wasActive = activeSet.has(id)
  const delta = wasActive ? -1 : 1

  if (wasActive) {
    activeSet.delete(id)
  } else {
    activeSet.add(id)
    triggerReactionPop(btn)
  }
  counts[id] = Math.max(0, (counts[id] ?? 0) + delta)
  saveReactions(storageKey, activeSet)
  onSync()

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, reaction: id, delta }),
    })
    if (!res.ok) throw new Error('Request failed')
    const data = (await res.json()) as { reactions?: Record<string, number> }
    if (!isDestroyed?.() && data.reactions) {
      Object.assign(counts, data.reactions)
      onServerUpdate?.(data.reactions)
      onSync()
    }
  } catch {
    if (wasActive) activeSet.add(id)
    else activeSet.delete(id)
    counts[id] = Math.max(0, (counts[id] ?? 0) - delta)
    saveReactions(storageKey, activeSet)
    onSync()
  } finally {
    inflight.delete(id)
  }
}
