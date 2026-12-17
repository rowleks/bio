/**
 * Copies text to the clipboard using the async Clipboard API with a
 * textarea + `execCommand('copy')` fallback for restricted contexts.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const input = document.createElement('textarea')
      input.value = text
      input.setAttribute('readonly', '')
      input.style.position = 'fixed'
      input.style.opacity = '0'
      document.body.appendChild(input)
      input.select()
      const legacyDoc = document as unknown as {
        execCommand?: (commandId: string) => boolean
      }
      const ok = legacyDoc.execCommand?.('copy') ?? false
      document.body.removeChild(input)
      return ok
    } catch {
      return false
    }
  }
}
