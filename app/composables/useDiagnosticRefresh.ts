import { useDocumentVisibility } from '@vueuse/core'

// Diagnostics and Wireless devices both read live values from the panel.
// Defer background work and catch up once, even after many events away.
export function useDiagnosticRefresh(resources: string[], read: () => void) {
  const { recent, onConfigRead } = usePanel()
  const visibility = useDocumentVisibility()
  let missed = false
  let timer: ReturnType<typeof setInterval> | undefined
  let soon: ReturnType<typeof setTimeout> | undefined

  function refresh() {
    clearTimeout(soon)
    missed = visibility.value === 'hidden'
    if (!missed)
      read()
  }

  watch(visibility, (value) => {
    if (missed && value === 'visible')
      refresh()
  })

  // An empty resource means a stream reconnect. The app already
  // invalidates all queries under CONFIG_KEY in that case.
  const stopConfig = onConfigRead((resource, changed) => {
    if (resources.includes(resource) && (!changed || changed.length))
      refresh()
  })

  // Give the service time to update its counts after a burst of events.
  watch(() => recent.value[0], (ev) => {
    if (ev && (ev.type === 'zone' || ev.type === 'log')) {
      clearTimeout(soon)
      soon = setTimeout(refresh, 2000)
    }
  })

  onMounted(() => {
    timer = setInterval(refresh, 60_000)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    clearTimeout(soon)
    stopConfig()
  })
}
