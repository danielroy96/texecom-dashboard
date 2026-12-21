import { getCurrentScope, onScopeDispose, ref } from 'vue'

/**
 * The time, ticking every second while anything on screen uses it (countdowns, "2 min ago").
 * One timer for the whole app.
 */
const now = ref(Date.now())
let users = 0
let timer: ReturnType<typeof setInterval> | undefined

export function useNow() {
  if (getCurrentScope()) {
    if (users++ === 0) {
      now.value = Date.now()
      timer = setInterval(() => (now.value = Date.now()), 1000)
    }
    onScopeDispose(() => {
      if (--users === 0)
        clearInterval(timer)
    })
  }
  return now
}
