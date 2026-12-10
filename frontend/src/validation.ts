// Optional sign, then digits with an optional decimal point: 7, -2.5, +.5, 3.
const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/

export type ParsedOperand = { value: number } | { error: string }

export function parseOperand(text: string): ParsedOperand {
  const trimmed = text.trim()
  if (!trimmed) return { error: 'Enter a number.' }
  if (!DECIMAL.test(trimmed)) {
    return { error: 'Use digits, with an optional sign and decimal point, like -12.5.' }
  }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { error: 'This number is too large.' }
  return { value }
}

/** Longer than any finite integer; rejects absurd clipboard contents. */
export const MAX_PASTE_LENGTH = 400

/**
 * Checks pasted text and returns it as the number to enter. Digits are never
 * rounded or cut. Scientific notation is accepted only exactly as this
 * calculator writes it, such as 1.5e+25, so it cannot be reinterpreted.
 */
export function parsePasted(raw: string): { text: string } | { error: string } {
  const invalid = { error: 'Paste a single number, like -12.5.' }
  let text = raw.trim()
  if (!text) return invalid
  if (text.length > MAX_PASTE_LENGTH) return { error: 'The pasted text is too long.' }
  if (text.includes('e')) {
    const value = Number(text)
    return Number.isFinite(value) && String(value) === text ? { text } : invalid
  }
  if (!DECIMAL.test(text)) return invalid
  if (!Number.isFinite(Number(text))) return { error: 'The pasted number is too large.' }
  // Written as the keypad would: no plus sign, and a digit before the point.
  text = text.replace(/^\+/, '').replace(/^(-?)\./, '$10.')
  return { text }
}

export const PRECISION_NOTICE =
  'This value is outside the safe integer range and may lose precision.'

/**
 * True for integers JavaScript cannot hold exactly. It does not detect other
 * kinds of precision loss, such as inexact decimals.
 */
export const isUnsafeInteger = (value: number) =>
  Number.isInteger(value) && !Number.isSafeInteger(value)
