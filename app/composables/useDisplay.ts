import type { Ref } from 'vue'
import type { DisplayUpdate, Screen } from '~/utils/types'

// A keypad's screen, live, for as long as the calling component is mounted and the tab is
// visible. The panel is only read while someone is watching, so hidden tabs let go of it.
// `which` picks the keypad (GET /v1/display/screens); changing it switches straight over.

// The last screen of each keypad, for the sign-in: coming back to the keypad shows it at once,
// as "last known" (not connected, so its keys stay off) until a fresh one arrives.
const lastScreens = new Map<string, Screen>()

/** Forget the last screens: on signing out. */
export function forgetScreens() {
  lastScreens.clear()
}

export function useDisplay(which: Ref<string> = ref('app')) {
  const { token, expired } = useAuth()
  const screen = ref<Screen | null>(lastScreens.get(which.value) ?? null)
  const error = ref<string | null>(null)
  const errorCode = ref<string | null>(null) // "udl_busy" while the panel isn't taking UDL
  const connected = ref(false)
  const paused = ref(false) // the tab is hidden, so we've let go of the panel
  let abort: AbortController | null = null
  let stopped = false
  let running = false
  let switching = false
  const wanted = () => !stopped && !document.hidden

  async function run() {
    if (running)
      return
    running = true
    while (wanted()) {
      abort = new AbortController()
      try {
        const res = await fetch(`/api/display?screen=${encodeURIComponent(which.value)}`, {
          headers: { Authorization: `Bearer ${await token()}` },
          signal: abort.signal,
        })
        if (res.status === 401) {
          expired()
          break
        }
        if (!res.ok || !res.body)
          throw new Error(`keypad stream: ${res.status}`)
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
        let buf = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done || abort.signal.aborted)
            break
          buf += value
          let end = buf.indexOf('\n\n')
          while (end >= 0) {
            const data = buf.slice(0, end).split('\n').find(l => l.startsWith('data: '))
            if (data) {
              const u = JSON.parse(data.slice(6)) as DisplayUpdate
              if (u.screen) {
                // Response headers alone don't refresh the last screen after a reconnect.
                screen.value = u.screen
                lastScreens.set(which.value, u.screen)
                connected.value = true
                error.value = null
                errorCode.value = null
              }
              else if (u.error) {
                error.value = u.error
                errorCode.value = u.code ?? null
              }
            }
            buf = buf.slice(end + 2)
            end = buf.indexOf('\n\n')
          }
        }
      }
      catch {
        // closed, dropped or refused: wait, then try again (unless we were stopped)
      }
      connected.value = false
      if (switching)
        switching = false // straight on to the other keypad
      else if (wanted())
        await new Promise(r => setTimeout(r, 3000))
    }
    running = false
  }

  function onVisibility() {
    paused.value = document.hidden
    if (document.hidden) {
      connected.value = false
      abort?.abort()
    }
    else if (!stopped) {
      void run()
    }
  }

  watch(which, (id) => {
    connected.value = false
    screen.value = lastScreens.get(id) ?? null
    error.value = null
    errorCode.value = null
    if (running) {
      switching = true
      abort?.abort()
    }
  })

  onMounted(() => {
    paused.value = document.hidden
    document.addEventListener('visibilitychange', onVisibility)
    void run()
  })
  onBeforeUnmount(() => {
    stopped = true
    document.removeEventListener('visibilitychange', onVisibility)
    abort?.abort()
  })

  return {
    screen,
    error,
    errorCode,
    connected,
    paused,
  }
}
