/**
 * Content-block text folding shared by the host projection fold and the
 * browser window fold, kept free of zod so the client bundle never carries
 * the schema dependency.
 *
 * @module dsh-message-timeline/text
 */

/** Placeholder replacing message content that carries no text block. */
export const NON_TEXT_PLACEHOLDER = '[非文本内容]'

/**
 * Concatenate the text blocks of one message's content blocks.
 * @param content - message content blocks.
 * @returns the joined trimmed text, or the non-text placeholder when the message has no text.
 */
export function timelineTextOf(content: readonly unknown[]): string {
  let text = ''
  let hasOther = false
  for (const block of content) {
    if (
      typeof block === 'object' && block !== null
      && (block as { type?: unknown }).type === 'text'
      && typeof (block as { text?: unknown }).text === 'string'
    ) {
      text += (text === '' ? '' : ' ') + (block as { text: string }).text
    } else {
      hasOther = true
    }
  }
  text = text.trim()
  if (text === '' && hasOther) return NON_TEXT_PLACEHOLDER
  if (text !== '' && hasOther) return `${text} …`
  return text
}
