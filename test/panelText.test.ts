import type { Field } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { matches } from '~/utils/format'
import { messageLines, messageReading, messageValue, panelTextError, pastedMessage, previewLine, twoLineMessage } from '~/utils/panelText'

const service: Field = {
  key: 'service',
  label: 'Service message',
  kind: 'text',
  size: 32,
  writable: true,
  status: 'verified',
}

describe('keypad message text', () => {
  it('uses the exact 16-byte boundary, preserving leading spaces and the second line', () => {
    expect(messageLines('Call the installer')).toEqual(['Call the install', 'er'])
    const saved = 'Call Engineer to  Reset System'
    const [first, second] = messageLines(saved)
    expect(first).toBe('Call Engineer to')
    expect(second).toBe('  Reset System')
    expect(messageValue([first, second])).toBe(saved)
    expect(messageValue(['Call', second])).toBe('Call              Reset System')
    expect(messageValue(['', 'Panel'])).toBe('                Panel')
    expect(messageValue(['  Centre   ', ''])).toBe('  Centre')
    expect(messageValue(['', ''])).toBe('')
    expect(messageReading(saved)).toBe('Call Engineer to\n  Reset System')
    expect(messageReading('')).toBe('(blank)\n(blank)')
    for (let n = 0; n <= 32; ++n) {
      const text = 'A'.repeat(n)
      expect(messageValue(messageLines(text))).toBe(text)
    }
  })
  it('accepts both clipboard formats without cutting off the second line', () => {
    expect(pastedMessage('Help\r\n0234')).toEqual(['Help', '0234'])
    expect(pastedMessage('Call Engineer to  Reset System')).toEqual(['Call Engineer to', '  Reset System'])
    expect(pastedMessage('Z'.repeat(32))).toEqual([
      'Z'.repeat(16),
      'Z'.repeat(16),
    ])
    expect(pastedMessage('Z'.repeat(33))).toBeUndefined()
    expect(pastedMessage('A\nB\nC')).toBeUndefined()
    expect(pastedMessage(`A\n${'B'.repeat(17)}`)).toBeUndefined()
  })
  it('applies the two-line layout to full LCD messages only', () => {
    expect(twoLineMessage('messages', service)).toBe(true)
    expect(twoLineMessage('zones', service)).toBe(false)
    expect(twoLineMessage('messages', { ...service, size: 16 })).toBe(false)
    expect(twoLineMessage('messages', { ...service, kind: 'secret' })).toBe(false)
  })
  it('matches saved content across the gap between lines', () => {
    expect(matches(service, 'to reset', 'Call Engineer to  Reset System')).toBe(true)
    expect(matches(service, 'installer', 'Call the installer')).toBe(true)
    expect(matches(service, 'installer')).toBe(false)
  })
  it('rejects text the service cannot encode and uses placeholders only in the preview', () => {
    expect(panelTextError('  #/~z', 16)).toBeUndefined()
    expect(panelTextError('x'.repeat(17), 16)).toMatch(/16 characters/)
    for (const char of [
      'é',
      '—',
      '⌚',
      '\n',
      '\x7F',
      '\xA0',
      '\t',
    ]) {
      const lines: [string, string] = ['One', `AB${char}`]
      const text = messageValue(lines)
      expect(panelTextError(text, 32, true)).toMatch(/Line 2, character 3/)
      expect(previewLine(lines[1])).toBe('AB?')
      expect(messageLines(text)).toEqual(lines)
    }
  })
})
