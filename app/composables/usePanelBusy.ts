import { ApiError } from './useApi'

// The panel ignores UDL (settings, logs, the hall keypad's screen) for about a minute after
// someone types at a keypad, while an engineer is in the menu, and just after the service
// restarts. The gateway then answers at once with code "udl_busy" and when to try again. This
// says so, counts down, and tries again on its own.

export function usePanelBusy(retry: () => unknown) {
  const until = ref<number | null>(null) // when the next try is due (ms)
  const now = ref(Date.now())
  let timer: ReturnType<typeof setTimeout> | undefined
  let tick: ReturnType<typeof setInterval> | undefined

  /** Call with a failed request's error: true when it was the panel being busy (and handled). */
  function handle(err: unknown): boolean {
    if (!(err instanceof ApiError) || err.data.code !== 'udl_busy')
      return false
    const seconds = Math.max(1, Number(err.data.retry_after) || 15)
    until.value = Date.now() + seconds * 1000
    now.value = Date.now()
    clearTimeout(timer)
    timer = setTimeout(() => void retry(), seconds * 1000)
    if (!tick)
      tick = setInterval(() => (now.value = Date.now()), 1000)
    return true
  }

  function clear() {
    until.value = null
    clearTimeout(timer)
    clearInterval(tick)
    tick = undefined
  }

  onBeforeUnmount(clear)

  const busy = computed(() => until.value !== null)
  const secondsLeft = computed(() => until.value === null
    ? 0
    : Math.max(0, Math.ceil((until.value - now.value) / 1000)))
  return { busy, secondsLeft, handle, clear }
}
