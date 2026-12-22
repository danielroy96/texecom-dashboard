import { describe, expect, it } from 'vitest'
import { ApiError, ERROR_MESSAGES, errorCode, explainError } from '~/utils/errors'

describe('explainError', () => {
  it('keeps request details out of a connection failure', () => {
    const message = explainError(new ApiError(0, '[POST] <no response>'))
    expect(message).toContain('No reply')
    expect(message).not.toContain('POST')
    for (const status of [502, 504]) {
      const detail = explainError(new ApiError(status, 'Internal gateway address'))
      expect(detail).toContain('alarm service')
      expect(detail).not.toContain('gateway address')
    }
  })

  it('uses the screen\'s own words, then the usual ones, then what came back', () => {
    const busy = new ApiError(503, 'raw', { code: 'udl_busy' })
    expect(explainError(busy, { udl_busy: 'mine' })).toBe('mine')
    expect(explainError(busy)).toBe(ERROR_MESSAGES.udl_busy)
    expect(explainError(new ApiError(500, 'raw', { code: 'new_one' }))).toBe('raw')
    expect(explainError(new Error('plain'))).toBe('plain')
  })
  it('warns when a lockout is near', () => {
    const wrong = (left: number) => new ApiError(403, '', { code: 'wrong_code', tries_left: left })
    expect(explainError(wrong(1))).toContain('1 more wrong code locks')
    expect(explainError(wrong(2))).toContain('2 more wrong codes lock')
    expect(explainError(wrong(0))).toBe(ERROR_MESSAGES.wrong_code)
  })
  it('says what the app is busy with', () => {
    expect(explainError(new ApiError(409, '', { code: 'busy', busy_with: 'changing a setting' })))
      .toBe('The app is busy changing a setting just now. Try again in a moment.')
    expect(explainError(new ApiError(409, '', { code: 'busy' }))).toBe(ERROR_MESSAGES.busy)
  })
  it('reads the code', () => {
    expect(errorCode(new ApiError(409, '', { code: 'busy' }))).toBe('busy')
    expect(errorCode(new Error('x'))).toBeUndefined()
  })
})

// Every code texecom-service can send has a message here (internal/api/errors.go).
describe('error messages', () => {
  it('cover the service\'s codes', async () => {
    const { readFile } = await import('node:fs/promises')
    let go: string
    try {
      go = await readFile(new URL('../../texecom-service/internal/api/errors.go', import.meta.url), 'utf8')
    }
    catch {
      return // the service isn't checked out alongside
    }
    const codes = [
      ...go.matchAll(/Code\w+\s*=\s*"([a-z_]+)"/g),
    ].map(m => m[1]!)
    expect(codes.length).toBeGreaterThan(10)
    expect(codes.filter(c => !(c in ERROR_MESSAGES))).toEqual([])
  })
})
