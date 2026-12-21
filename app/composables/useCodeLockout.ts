import { computed, ref } from 'vue'
import { ApiError, errorCode } from '~/utils/errors'
import { useNow } from './useNow'

/**
 * The app's lockout after too many wrong codes. texecom-service counts wrong codes for the whole
 * app, not per screen, so a lockout from disarming also stops omitting and tests: this is
 * shared. `note` takes any error and starts the countdown if it's a lockout.
 */
const lockedUntil = ref(0)

export function useCodeLockout() {
  const now = useNow()
  const left = computed(() => Math.max(0, Math.ceil((lockedUntil.value - now.value) / 1000)))

  function note(err: unknown) {
    if (errorCode(err) === 'locked_out' && err instanceof ApiError)
      lockedUntil.value = Date.now() + 1000 * Math.max(1, Number(err.data.retry_after) || 90)
  }

  /** The time left, in words ("1 min 30 s"). */
  const leftText = computed(() => {
    const s = left.value
    return s >= 60
      ? `${Math.floor(s / 60)} min${s % 60
        ? ` ${s % 60} s`
        : ''}`
      : `${s} s`
  })

  function canSubmit(code: string) {
    return left.value === 0 && /^\d{4,6}$/.test(code)
  }

  return { left, leftText, note, canSubmit }
}
