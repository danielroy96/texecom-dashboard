import type { DisplayUpdate, Screen } from '~/utils/types'

// The keypad screen, live, for as long as the calling component is mounted and the tab is
// visible. The panel is only read while someone is watching, so hidden tabs let go of it.

export function useDisplay() {
  const { token } = useAuth()
  const screen = ref<Screen | null>(null)
  const error = ref<string | null>(null)
  const connected = ref(false)
  const paused = ref(false) // the tab is hidden, so we've let go of the panel
  let abort: AbortController | null = null
  let stopped = false
  let running = false
  const wanted = () => !stopped && !document.hidden

  async function run() {
    if (running)
      return
    running = true
    while (wanted()) {
      abort = new AbortController()
      try {
        const res = await fetch('/api/display', {
          headers: { Authorization: `Bearer ${await token()}` },
          signal: abort.signal,
        })
        if (!res.ok || !res.body)
          throw new Error(`keypad stream: ${res.status}`)
        connected.value = true
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
        let buf = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done)
            break
          buf += value
          let end = buf.indexOf('\n\n')
          while (end >= 0) {
            const data = buf.slice(0, end).split('\n').find(l => l.startsWith('data: '))
            if (data) {
              const u = JSON.parse(data.slice(6)) as DisplayUpdate
              if (u.screen) {
                screen.value = u.screen
                error.value = null
              }
              else if (u.error) {
                error.value = u.error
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
      if (wanted())
        await new Promise(r => setTimeout(r, 3000))
    }
    running = false
  }

  function onVisibility() {
    paused.value = document.hidden
    if (document.hidden)
      abort?.abort()
    else if (!stopped)
      void run()
  }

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

  return { screen, error, connected, paused }
}
