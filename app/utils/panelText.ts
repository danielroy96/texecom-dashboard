import type { Field, FieldValue } from './types'

// The service accepts printable ASCII and stores one byte per character.
// Leave unsupported characters in the draft so the user can correct them.
export function panelTextError(text: string, limit: number, twoLines = false) {
  const index = text.search(/[^\x20-\x7E]/u)
  if (index >= 0) {
    const position = twoLines
      ? `Line ${Math.floor(index / 16) + 1}, character ${index % 16 + 1}`
      : `Character ${index + 1}`
    return `${position} isn’t supported. Use plain letters, numbers and punctuation.`
  }
  if (text.length > limit)
    return `Use up to ${limit} characters.`
}

export function previewLine(text: string) {
  return text.replace(/[^\x20-\x7E]/gu, '?')
}

export function twoLineMessage(resource: string | undefined, field: Field) {
  return resource === 'messages' && field.kind === 'text' && field.size === 32
}

// The second line starts at byte 16. Spaces at the start of either line
// are significant. Only ordinary spaces at the end are panel padding.
export function messageLines(text: string): [string, string] {
  return [
    text.slice(0, 16).replace(/ +$/u, ''),
    text.slice(16).replace(/ +$/u, ''),
  ]
}

export function messageValue(lines: [string, string]) {
  const [first, second] = lines
  return (first.padEnd(16) + second).replace(/ +$/u, '')
}

// Accept a complete Wintex field or two explicit lines. Never clip
// clipboard text to fit one of the inputs.
export function pastedMessage(text: string): [string, string] | undefined {
  const [first, second, extra] = text.split(/\r\n?|\n/)
  if (second === undefined) {
    return text.length <= 32
      ? messageLines(text)
      : undefined
  }
  if (extra === undefined && first!.length <= 16 && second.length <= 16)
    return [first!, second]
}

export function messageReading(value: FieldValue | undefined) {
  const [first, second] = messageLines(String(value ?? ''))
  return [first || '(blank)', second || '(blank)'].join('\n')
}
