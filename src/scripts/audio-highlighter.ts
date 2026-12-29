export interface AudioCue {
  t: number
  d: number
  text: string
}

export interface AudioCueFile {
  version: number
  duration?: number
  cues: AudioCue[]
}

export interface ReturnButtonState {
  visible: boolean
  direction: 'up' | 'down'
}

interface DomTarget {
  index: number
  kind: 'sentence' | 'code'
  text: string
  normalized: string
  tokens: string[]
  tokenSet: Set<string>
  elements: HTMLElement[]
  cueTime: number | null
}

export interface AudioHighlighterOptions {
  proseSelector?: string
  titleSelector?: string
  onSeekTarget?: (targetIndex: number, cueTime: number | null) => void
  onReturnStateChange?: (state: ReturnButtonState) => void
}

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'SVG',
  'BUTTON',
  'FIGCAPTION',
  'NOSCRIPT',
])

const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6'])

const BLOCK_TAGS = new Set([
  'P',
  'LI',
  'BLOCKQUOTE',
  ...HEADING_TAGS,
  'TD',
  'TH',
  'DT',
  'DD',
])

const ABBREV_END_REGEX =
  /\b(?:vs|e\.g|i\.e|etc|mr|mrs|ms|dr|prof|jr|sr|st|no)\.$/i

const CODE_CUE_REGEX =
  /^read the (?:code block|terminal commands|.+ code block) in the article\.?$/i

const sentenceSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('en', { granularity: 'sentence' })
    : null

function normalizeForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\be\.g\./g, 'for example')
    .replace(/\bi\.e\./g, 'that is')
    .replace(/\betc\./g, 'etcetera')
    .replace(/\bvs\.?(?=\s|$)/g, 'versus')
    .replace(/&/g, ' and ')
    .replace(/×/g, ' times ')
    .replace(/(?:=>|->|→)/g, ' to ')
    .replace(/\b(\d+(?:\.\d+)?)\s*ms\b/g, '$1 milliseconds')
    .replace(/\b(\d+(?:\.\d+)?)\s*kb\b/g, '$1 kilobytes')
    .replace(/\b(\d+(?:\.\d+)?)\s*mb\b/g, '$1 megabytes')
    .replace(/\b(\d+(?:\.\d+)?)\s*gb\b/g, '$1 gigabytes')
    .replace(/\b(\d+(?:\.\d+)?)\s*tb\b/g, '$1 terabytes')
    .replace(/[—–]/g, ' ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenize(normalized: string): string[] {
  return normalized ? normalized.split(' ') : []
}

function mergeAbbreviationSegments(
  segments: Array<{ start: number; end: number; text: string }>,
  fullText: string
): Array<{ start: number; end: number; text: string }> {
  if (segments.length <= 1) return segments
  const merged: Array<{ start: number; end: number; text: string }> = []
  for (const seg of segments) {
    const prev = merged.at(-1)
    if (prev && ABBREV_END_REGEX.test(prev.text)) {
      prev.end = seg.end
      prev.text = fullText.slice(prev.start, seg.end).trim()
    } else {
      merged.push({ ...seg })
    }
  }
  return merged
}

function segmentSentences(
  text: string
): Array<{ start: number; end: number; text: string }> {
  const results: Array<{ start: number; end: number; text: string }> = []
  if (sentenceSegmenter) {
    for (const seg of sentenceSegmenter.segment(text)) {
      const trimmed = seg.segment.trim()
      if (!trimmed) continue
      const leadingSpaces = seg.segment.length - seg.segment.trimStart().length
      const trailingSpaces = seg.segment.length - seg.segment.trimEnd().length
      const start = seg.index + leadingSpaces
      const end = seg.index + seg.segment.length - trailingSpaces
      results.push({ start, end, text: trimmed })
    }
    return mergeAbbreviationSegments(results, text)
  }

  const regex = /[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(text)) !== null) {
    const raw = match[0]
    const trimmed = raw.trim()
    if (!trimmed) continue
    const leadingSpaces = raw.length - raw.trimStart().length
    const trailingSpaces = raw.length - raw.trimEnd().length
    results.push({
      start: match.index + leadingSpaces,
      end: match.index + raw.length - trailingSpaces,
      text: trimmed,
    })
  }
  return mergeAbbreviationSegments(results, text)
}

function isSkippableNode(node: Node, root: HTMLElement): boolean {
  let curr: Node | null = node.parentNode
  while (curr && curr !== root) {
    if (curr instanceof HTMLElement) {
      if (
        SKIP_TAGS.has(curr.tagName) ||
        curr.getAttribute('aria-hidden') === 'true' ||
        curr.classList.contains('sr-only') ||
        curr.classList.contains('blog-image-figure') ||
        curr.classList.contains('code-block-wrapper') ||
        curr.tagName === 'PRE'
      ) {
        return true
      }
    }
    curr = curr.parentNode
  }
  return false
}

function collectTextNodes(block: HTMLElement): Text[] {
  const nodes: Text[] = []
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) {
        return NodeFilter.FILTER_REJECT
      }
      if (isSkippableNode(node, block)) {
        return NodeFilter.FILTER_REJECT
      }
      return NodeFilter.FILTER_ACCEPT
    },
  })
  let current = walker.nextNode()
  while (current) {
    nodes.push(current as Text)
    current = walker.nextNode()
  }
  return nodes
}

function scoreOverlap(cueTokens: string[], target: DomTarget): number {
  if (cueTokens.length === 0 || target.tokens.length === 0) return 0
  let hits = 0
  for (const token of cueTokens) {
    if (target.tokenSet.has(token)) hits += 1
  }
  const cueCoverage = hits / cueTokens.length
  const targetCoverage = hits / target.tokens.length
  return cueCoverage * 0.65 + targetCoverage * 0.35
}

export function isValidCueFile(value: unknown): value is AudioCueFile {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (record.version !== 1) return false
  if (
    record.duration !== undefined &&
    (typeof record.duration !== 'number' ||
      !Number.isFinite(record.duration) ||
      record.duration <= 0)
  ) {
    return false
  }
  if (!Array.isArray(record.cues) || record.cues.length === 0) return false
  for (const cue of record.cues) {
    if (!cue || typeof cue !== 'object') return false
    const c = cue as Record<string, unknown>
    if (
      typeof c.t !== 'number' ||
      !Number.isFinite(c.t) ||
      c.t < 0 ||
      typeof c.text !== 'string'
    ) {
      return false
    }
    if (
      c.d !== undefined &&
      (typeof c.d !== 'number' || !Number.isFinite(c.d) || c.d < 0)
    ) {
      return false
    }
  }
  return true
}

export class AudioHighlighter {
  private proseEl: HTMLElement | null = null
  private titleEl: HTMLElement | null = null
  private targets: DomTarget[] = []
  private cues: AudioCue[] = []
  private cueDuration: number | null = null
  private cueToTarget: number[] = []
  private activeTargetIndex = -1
  private enabled = true
  private interactive = false
  private prepared = false
  private destroyed = false
  private userPausedScroll = false
  private lastProgrammaticScrollAt = 0
  private returnCheckRaf = 0
  private lastReturnVisible = false
  private lastReturnDirection: 'up' | 'down' = 'up'
  private onSeekTarget?: (targetIndex: number, cueTime: number | null) => void
  private onReturnStateChange?: (state: ReturnButtonState) => void
  private proseSelector: string
  private titleSelector: string
  private cleanupListeners: (() => void) | null = null

  constructor(options: AudioHighlighterOptions = {}) {
    this.proseSelector = options.proseSelector ?? '.mono-prose'
    this.titleSelector = options.titleSelector ?? 'article h1.page-title'
    this.onSeekTarget = options.onSeekTarget
    this.onReturnStateChange = options.onReturnStateChange
  }

  public setEnabled(enabled: boolean) {
    if (this.destroyed) return
    this.enabled = enabled
    this.syncInteractiveAttr()
    if (!enabled) {
      this.clearActiveElements()
      this.emitReturnState(false, this.lastReturnDirection)
    } else {
      this.userPausedScroll = false
      if (this.activeTargetIndex >= 0) {
        this.applyTargetHighlight(this.activeTargetIndex, true)
      }
      this.updateReturnState()
    }
  }

  public setInteractive(interactive: boolean) {
    if (this.destroyed) return
    this.interactive = interactive
    this.syncInteractiveAttr()
    this.updateReturnState()
  }

  public resumeAutoScroll() {
    if (this.destroyed) return
    this.userPausedScroll = false
    this.updateReturnState()
  }

  private scrollAnchorIntoView(anchor: HTMLElement) {
    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches
    this.lastProgrammaticScrollAt = performance.now()
    anchor.scrollIntoView({
      block: 'center',
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    })
  }

  public jumpToActive() {
    if (this.destroyed || !this.enabled || this.activeTargetIndex < 0) return
    const anchor = this.targets[this.activeTargetIndex]?.elements[0]
    if (!anchor) return

    this.userPausedScroll = false
    this.scrollAnchorIntoView(anchor)
    this.emitReturnState(false, this.lastReturnDirection)
  }

  public prepareDom(): boolean {
    if (this.destroyed) return false
    if (this.prepared) return this.targets.length > 0

    this.proseEl = document.querySelector<HTMLElement>(this.proseSelector)
    this.titleEl = document.querySelector<HTMLElement>(this.titleSelector)
    if (!this.proseEl) return false

    this.targets = []

    if (this.titleEl) {
      this.segmentBlock(this.titleEl)
    }

    const walkBlocks = (container: HTMLElement) => {
      for (const child of Array.from(container.children)) {
        if (!(child instanceof HTMLElement)) continue
        if (
          child.tagName === 'PRE' ||
          child.classList.contains('code-block-wrapper')
        ) {
          this.registerCodeBlock(child)
          continue
        }
        if (child.tagName === 'UL' || child.tagName === 'OL') {
          for (const li of Array.from(child.children)) {
            if (li instanceof HTMLElement) {
              this.segmentContainer(li)
            }
          }
          continue
        }
        if (child.tagName === 'BLOCKQUOTE') {
          this.segmentContainer(child)
          continue
        }
        if (BLOCK_TAGS.has(child.tagName)) {
          this.segmentBlock(child)
          continue
        }
        if (
          child.tagName === 'FIGURE' ||
          child.classList.contains('blog-image-figure')
        ) {
          continue
        }
        walkBlocks(child)
      }
    }

    walkBlocks(this.proseEl)
    this.bindEvents()
    this.prepared = true
    this.syncInteractiveAttr()
    return this.targets.length > 0
  }

  private segmentContainer(container: HTMLElement) {
    const hasNestedStructure = Array.from(container.children).some(
      (c) =>
        c instanceof HTMLElement &&
        (BLOCK_TAGS.has(c.tagName) ||
          c.tagName === 'UL' ||
          c.tagName === 'OL' ||
          c.tagName === 'PRE' ||
          c.classList.contains('code-block-wrapper'))
    )
    if (!hasNestedStructure) {
      this.segmentBlock(container)
      return
    }
    for (const child of Array.from(container.children)) {
      if (!(child instanceof HTMLElement)) continue
      if (
        child.tagName === 'PRE' ||
        child.classList.contains('code-block-wrapper')
      ) {
        this.registerCodeBlock(child)
      } else if (child.tagName === 'UL' || child.tagName === 'OL') {
        for (const li of Array.from(child.children)) {
          if (li instanceof HTMLElement) this.segmentContainer(li)
        }
      } else {
        this.segmentContainer(child)
      }
    }
  }

  private registerCodeBlock(el: HTMLElement) {
    const index = this.targets.length
    el.dataset.audioCodeIndex = String(index)
    const tokens = ['read', 'the', 'code', 'block', 'in', 'the', 'article']
    this.targets.push({
      index,
      kind: 'code',
      text: 'Read the code block in the article.',
      normalized: 'read the code block in the article',
      tokens,
      tokenSet: new Set(tokens),
      elements: [el],
      cueTime: null,
    })
  }

  private segmentBlock(block: HTMLElement) {
    const textNodes = collectTextNodes(block)
    if (textNodes.length === 0) return

    let fullText = ''
    const nodeRanges: Array<{ node: Text; start: number; end: number }> = []
    for (let i = 0; i < textNodes.length; i += 1) {
      const node = textNodes[i]
      const value = node.nodeValue ?? ''
      if (
        i > 0 &&
        fullText.length > 0 &&
        !/\s$/.test(fullText) &&
        !/^\s/.test(value)
      ) {
        fullText += ' '
      }
      const start = fullText.length
      fullText += value
      const end = fullText.length
      nodeRanges.push({ node, start, end })
    }

    const trimmedFull = fullText.trim()
    if (!trimmedFull) return
    const lead = fullText.length - fullText.trimStart().length
    const trail = fullText.length - fullText.trimEnd().length
    const sentences = HEADING_TAGS.has(block.tagName)
      ? [{ start: lead, end: fullText.length - trail, text: trimmedFull }]
      : segmentSentences(fullText)
    if (sentences.length === 0) return

    const targetStartIdx = this.targets.length
    const sentenceEls: HTMLElement[][] = sentences.map(() => [])

    // Monotonic pointer across sentences for O(textNodes + sentences) slicing
    let sentenceCursor = 0
    for (const range of nodeRanges) {
      const { node, start: nodeStart, end: nodeEnd } = range
      const nodeText = node.nodeValue ?? ''
      const slices: Array<{
        localStart: number
        localEnd: number
        sentenceIdx: number
      }> = []

      while (
        sentenceCursor < sentences.length &&
        sentences[sentenceCursor].end <= nodeStart
      ) {
        sentenceCursor += 1
      }

      for (let sIdx = sentenceCursor; sIdx < sentences.length; sIdx += 1) {
        const seg = sentences[sIdx]
        if (seg.start >= nodeEnd) break
        const overlapStart = Math.max(nodeStart, seg.start)
        const overlapEnd = Math.min(nodeEnd, seg.end)
        if (overlapStart < overlapEnd) {
          slices.push({
            localStart: overlapStart - nodeStart,
            localEnd: overlapEnd - nodeStart,
            sentenceIdx: targetStartIdx + sIdx,
          })
        }
      }

      if (slices.length === 0) continue

      const frag = document.createDocumentFragment()
      let cursor = 0
      for (const slice of slices) {
        if (slice.localStart > cursor) {
          frag.appendChild(
            document.createTextNode(nodeText.slice(cursor, slice.localStart))
          )
        }
        const span = document.createElement('span')
        span.className = 'audio-sentence'
        span.dataset.audioSentence = String(slice.sentenceIdx)
        span.textContent = nodeText.slice(slice.localStart, slice.localEnd)
        frag.appendChild(span)
        sentenceEls[slice.sentenceIdx - targetStartIdx].push(span)
        cursor = slice.localEnd
      }
      if (cursor < nodeText.length) {
        frag.appendChild(document.createTextNode(nodeText.slice(cursor)))
      }
      node.parentNode?.replaceChild(frag, node)
    }

    for (let sIdx = 0; sIdx < sentences.length; sIdx += 1) {
      const clean = sentences[sIdx].text.replace(/\s+/g, ' ').trim()
      const normalized = normalizeForMatch(clean)
      const tokens = tokenize(normalized)
      this.targets.push({
        index: targetStartIdx + sIdx,
        kind: 'sentence',
        text: clean,
        normalized,
        tokens,
        tokenSet: new Set(tokens),
        elements: sentenceEls[sIdx],
        cueTime: null,
      })
    }
  }

  public loadCues(cueFile: AudioCueFile): boolean {
    if (this.destroyed || !isValidCueFile(cueFile)) return false
    if (!this.prepareDom()) return false

    this.cues = cueFile.cues
    this.cueDuration =
      typeof cueFile.duration === 'number' &&
      Number.isFinite(cueFile.duration) &&
      cueFile.duration > 0
        ? cueFile.duration
        : null
    this.cueToTarget = new Array(this.cues.length).fill(-1)
    for (const t of this.targets) {
      t.cueTime = null
    }

    let targetPtr = 0
    for (let ci = 0; ci < this.cues.length; ci += 1) {
      const cue = this.cues[ci]
      const isCodeCue = CODE_CUE_REGEX.test(cue.text.trim())

      if (isCodeCue) {
        const searchLimit = Math.min(this.targets.length, targetPtr + 12)
        let matchedCodeIdx = -1
        for (let ti = targetPtr; ti < searchLimit; ti += 1) {
          if (this.targets[ti].kind === 'code') {
            matchedCodeIdx = ti
            break
          }
        }
        if (matchedCodeIdx !== -1) {
          this.cueToTarget[ci] = matchedCodeIdx
          this.targets[matchedCodeIdx].cueTime ??= cue.t
          targetPtr = matchedCodeIdx + 1
          while (
            targetPtr < this.targets.length &&
            this.targets[targetPtr].kind === 'code'
          ) {
            targetPtr += 1
          }
          continue
        }
      }

      const cueNorm = normalizeForMatch(cue.text)
      const cueTokens = tokenize(cueNorm)
      const windowStart = Math.max(0, targetPtr - 1)
      const windowEnd = Math.min(this.targets.length, targetPtr + 8)

      let bestIdx = -1
      let bestScore = 0
      for (let ti = windowStart; ti < windowEnd; ti += 1) {
        const target = this.targets[ti]
        if (target.kind === 'code') continue
        if (
          cueNorm &&
          target.normalized &&
          (target.normalized.includes(cueNorm) ||
            cueNorm.includes(target.normalized))
        ) {
          bestIdx = ti
          bestScore = 1
          break
        }
        const score = scoreOverlap(cueTokens, target)
        if (score > bestScore) {
          bestScore = score
          bestIdx = ti
        }
      }

      if (bestIdx !== -1 && bestScore >= 0.24) {
        this.cueToTarget[ci] = bestIdx
        this.targets[bestIdx].cueTime ??= cue.t
        targetPtr = Math.max(targetPtr, bestIdx + 1)
      } else {
        // Skip any consecutive code targets when falling back for a non-code prose cue
        let fallbackIdx = targetPtr
        while (
          fallbackIdx < this.targets.length &&
          this.targets[fallbackIdx].kind === 'code'
        ) {
          fallbackIdx += 1
        }
        if (fallbackIdx < this.targets.length) {
          this.cueToTarget[ci] = fallbackIdx
          this.targets[fallbackIdx].cueTime ??= cue.t
          targetPtr = fallbackIdx + 1
        }
      }
    }

    // Backfill any unmapped DOM targets so every clickable sentence has a valid cue time
    let lastKnownTime: number | null = this.cues[0]?.t ?? null
    for (const target of this.targets) {
      if (target.cueTime !== null) {
        lastKnownTime = target.cueTime
      } else if (lastKnownTime !== null) {
        target.cueTime = lastKnownTime
      }
    }

    return true
  }

  public getTtsSegments(): string[] {
    if (this.destroyed || !this.prepareDom()) return []
    return this.targets.map((t) =>
      t.kind === 'code' ? 'Read the code block in the article.' : t.text
    )
  }

  private getDurationScale(mediaDuration?: number): number {
    if (
      this.cueDuration &&
      mediaDuration &&
      Number.isFinite(mediaDuration) &&
      mediaDuration > 0 &&
      Math.abs(this.cueDuration - mediaDuration) > 1
    ) {
      return this.cueDuration / mediaDuration
    }
    return 1
  }

  public cueTimeToMediaTime(cueTime: number, mediaDuration?: number): number {
    if (!Number.isFinite(cueTime) || cueTime < 0) return 0
    const scale = this.getDurationScale(mediaDuration)
    const rawMediaTime = cueTime / scale
    return Math.max(0, rawMediaTime - 0.03)
  }

  public syncTime(seconds: number, mediaDuration?: number) {
    if (
      this.destroyed ||
      this.cues.length === 0 ||
      !Number.isFinite(seconds) ||
      seconds < 0
    ) {
      return
    }
    const scaledSeconds = seconds * this.getDurationScale(mediaDuration)
    const lookahead = scaledSeconds + 0.05
    if (lookahead < this.cues[0].t) {
      this.setActiveTarget(-1)
      return
    }

    let lo = 0
    let hi = this.cues.length - 1
    let found = 0
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (this.cues[mid].t <= lookahead) {
        found = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }

    const targetIdx = this.cueToTarget[found] ?? -1
    this.setActiveTarget(targetIdx)
  }

  private clearActiveElements() {
    if (this.activeTargetIndex >= 0) {
      const prev = this.targets[this.activeTargetIndex]
      if (prev) {
        for (const el of prev.elements) {
          delete el.dataset.audioActive
        }
      }
    }
  }

  public setActiveTarget(targetIndex: number, allowAutoScroll = true) {
    if (this.destroyed || targetIndex === this.activeTargetIndex) return

    this.clearActiveElements()
    this.activeTargetIndex = targetIndex

    if (!this.enabled || targetIndex < 0) {
      this.emitReturnState(false, this.lastReturnDirection)
      return
    }
    this.applyTargetHighlight(targetIndex, allowAutoScroll)
  }

  public clearHighlight() {
    this.clearActiveElements()
    this.activeTargetIndex = -1
    this.emitReturnState(false, this.lastReturnDirection)
  }

  private emitReturnState(visible: boolean, direction: 'up' | 'down') {
    if (
      visible === this.lastReturnVisible &&
      direction === this.lastReturnDirection
    ) {
      return
    }
    this.lastReturnVisible = visible
    this.lastReturnDirection = direction
    this.onReturnStateChange?.({ visible, direction })
  }

  private updateReturnState(preMeasuredRect?: DOMRect) {
    if (
      this.destroyed ||
      !this.enabled ||
      !this.interactive ||
      !this.userPausedScroll ||
      this.activeTargetIndex < 0
    ) {
      this.emitReturnState(false, this.lastReturnDirection)
      return
    }
    const anchor = this.targets[this.activeTargetIndex]?.elements[0]
    if (!anchor) {
      this.emitReturnState(false, this.lastReturnDirection)
      return
    }
    const rect = preMeasuredRect ?? anchor.getBoundingClientRect()
    const vh = window.innerHeight || document.documentElement.clientHeight
    if (rect.bottom < 24) {
      this.emitReturnState(true, 'up')
    } else if (rect.top > vh - 24) {
      this.emitReturnState(true, 'down')
    } else {
      this.emitReturnState(false, this.lastReturnDirection)
    }
  }

  private applyTargetHighlight(targetIndex: number, scrollIfNeeded: boolean) {
    const target = this.targets[targetIndex]
    if (!target || target.elements.length === 0) return

    // Read layout geometry BEFORE mutating dataset attributes to avoid forced reflows
    const anchor = target.elements[0]
    const shouldMeasure = scrollIfNeeded || this.userPausedScroll
    const rect = shouldMeasure ? anchor.getBoundingClientRect() : undefined
    const vh = shouldMeasure
      ? window.innerHeight || document.documentElement.clientHeight
      : 0

    for (const el of target.elements) {
      el.dataset.audioActive = 'true'
    }

    if (scrollIfNeeded && !this.userPausedScroll && rect) {
      const topBand = vh * 0.18
      const bottomBand = vh * 0.72
      if (rect.top < topBand || rect.bottom > bottomBand) {
        this.scrollAnchorIntoView(anchor)
      }
      this.emitReturnState(false, this.lastReturnDirection)
      return
    }

    if (this.userPausedScroll) {
      this.updateReturnState(rect)
    }
  }

  private syncInteractiveAttr() {
    const active =
      !this.destroyed && this.prepared && this.interactive && this.enabled
    if (this.proseEl) {
      this.proseEl.dataset.audioInteractive = String(active)
    }
    if (this.titleEl) {
      this.titleEl.dataset.audioInteractive = String(active)
    }
  }

  private bindEvents() {
    this.cleanupListeners?.()

    const scheduleReturnCheck = () => {
      if (
        this.destroyed ||
        !this.enabled ||
        !this.interactive ||
        !this.userPausedScroll ||
        this.activeTargetIndex < 0 ||
        this.returnCheckRaf !== 0
      ) {
        return
      }
      this.returnCheckRaf = window.requestAnimationFrame(() => {
        this.returnCheckRaf = 0
        this.updateReturnState()
      })
    }

    const onUserScrollIntent = () => {
      if (
        this.destroyed ||
        !this.enabled ||
        !this.interactive ||
        this.activeTargetIndex < 0
      ) {
        return
      }
      if (performance.now() - this.lastProgrammaticScrollAt < 650) return
      this.userPausedScroll = true
      scheduleReturnCheck()
    }

    const onKeyScrollIntent = (event: KeyboardEvent) => {
      if (
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'PageUp' ||
        event.key === 'PageDown' ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        const activeTag = document.activeElement?.tagName
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return
        onUserScrollIntent()
      }
    }

    const onContentClick = (event: MouseEvent) => {
      if (
        this.destroyed ||
        !this.interactive ||
        !this.enabled ||
        !this.onSeekTarget
      ) {
        return
      }
      if (!(event.target instanceof Element)) return
      if (
        event.target.closest(
          'a, button, input, textarea, select, summary, [data-audio-ignore]'
        )
      ) {
        return
      }
      const selection = window.getSelection()?.toString().trim()
      if (selection) return

      const matchEl = event.target.closest<HTMLElement>(
        '[data-audio-sentence], [data-audio-code-index]'
      )
      const rawIdx =
        matchEl?.dataset.audioSentence ?? matchEl?.dataset.audioCodeIndex
      if (!rawIdx || !/^\d+$/.test(rawIdx)) return

      const idx = Number(rawIdx)
      const domTarget = this.targets[idx]
      if (domTarget) {
        this.userPausedScroll = false
        this.onSeekTarget(idx, domTarget.cueTime)
      }
    }

    window.addEventListener('wheel', onUserScrollIntent, { passive: true })
    window.addEventListener('touchmove', onUserScrollIntent, { passive: true })
    window.addEventListener('scroll', scheduleReturnCheck, { passive: true })
    window.addEventListener('keydown', onKeyScrollIntent)
    this.proseEl?.addEventListener('click', onContentClick)
    this.titleEl?.addEventListener('click', onContentClick)

    this.cleanupListeners = () => {
      if (this.returnCheckRaf !== 0) {
        window.cancelAnimationFrame(this.returnCheckRaf)
        this.returnCheckRaf = 0
      }
      window.removeEventListener('wheel', onUserScrollIntent)
      window.removeEventListener('touchmove', onUserScrollIntent)
      window.removeEventListener('scroll', scheduleReturnCheck)
      window.removeEventListener('keydown', onKeyScrollIntent)
      this.proseEl?.removeEventListener('click', onContentClick)
      this.titleEl?.removeEventListener('click', onContentClick)
    }
  }

  public destroy() {
    this.destroyed = true
    this.clearHighlight()
    this.interactive = false
    this.prepared = false
    this.syncInteractiveAttr()
    this.cleanupListeners?.()
    this.cleanupListeners = null
    this.targets = []
    this.cues = []
    this.cueToTarget = []
    this.proseEl = null
    this.titleEl = null
    this.onSeekTarget = undefined
    this.onReturnStateChange = undefined
  }
}
