import { describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useCodeLockout } from '~/composables/useCodeLockout'
import { ApiError } from '~/utils/errors'

describe('panel code prompts', () => {
  it('shares the service countdown between prompts, then accepts only 4 to 6 digits', () => {
    vi.useFakeTimers()
    const scope = effectScope()
    try {
      const disarm = scope.run(() => useCodeLockout())!
      disarm.note(new ApiError(429, 'Locked', { code: 'locked_out', retry_after: 90 }))
      expect(disarm.leftText.value).toBe('1 min 30 s')
      vi.advanceTimersByTime(89000)
      const omit = scope.run(() => useCodeLockout())!
      expect(omit.leftText.value).toBe('1 s')
      expect(omit.canSubmit('0000')).toBe(false)
      vi.advanceTimersByTime(1000)
      expect(disarm.left.value).toBe(0)
      for (const value of ['0000', '00000', '000000'])
        expect(omit.canSubmit(value)).toBe(true)
      for (const value of ['', '000', '0000000', '00x0', '0 00'])
        expect(omit.canSubmit(value)).toBe(false)
    }
    finally {
      scope.stop()
      vi.useRealTimers()
    }
  })
})
