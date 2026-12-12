import type { LogPage, PanelEvent, PanelInfo, Schema, StateSnapshot } from '~/utils/types'

// One live view of the panel for the whole app: identity, Connect state, the memory map's
// schema, and the gateway's event stream (kept running, reconnecting on its own).

const info = shallowRef<PanelInfo | null>(null)
const state = ref<StateSnapshot | null>(null)
const schema = shallowRef<Schema | null>(null)
const recent = ref<Array<PanelEvent & { at: Date }>>([])
const streaming = ref(false)
const loadError = ref<string | null>(null)
let started = false
let streamAbort: AbortController | null = null
let refresher: ReturnType<typeof setInterval> | undefined

function apply(ev: PanelEvent) {
  recent.value = [
    {
      ...ev,
      at: new Date(),
    },
    ...recent.value,
  ].slice(0, 50)
  const s = state.value
  if (!s)
    return
  if (ev.type === 'zone' && s.zones[ev.zone]) {
    // The event's `type` is "zone", not the zone's type: keep the zone's own.
    const { type: _event, zone, ...live } = ev
    s.zones[zone] = {
      ...s.zones[zone]!,
      ...live,
    }
  }
  else if (ev.type === 'area' && s.areas[ev.area]) {
    s.areas[ev.area]!.state = ev.state
  }
  else if (ev.type === 'power') {
    s.power = ev
  }
  else if (ev.type === 'output') {
    const outputs = s.outputs ?? (s.outputs = [])
    const now = {
      location: ev.location,
      name: ev.name,
      state: ev.state,
      at: new Date().toISOString(),
    }
    const i = outputs.findIndex(o => o.location === ev.location)
    if (i >= 0)
      outputs[i] = now
    else
      outputs.push(now)
  }
}

/**
 * Reads server-sent events with fetch (EventSource can't send the sign-in header), until
 * `signal` aborts. A 401 ends the sign-in. `reconnected` runs each time the stream comes back after
 * dropping: events sent meanwhile (an area finishing its exit, say) are gone.
 */
async function stream(token: () => Promise<string>, expired: () => void, reconnected: () => void, signal: AbortSignal) {
  let connects = 0
  while (!signal.aborted) {
    try {
      const res = await fetch('/api/events', {
        headers: { Authorization: `Bearer ${await token()}` },
        signal,
      })
      if (res.status === 401) {
        expired()
        return
      }
      if (!res.ok || !res.body)
        throw new Error(`event stream: ${res.status}`)
      streaming.value = true
      if (connects++ > 0)
        reconnected()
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
          if (data)
            apply(JSON.parse(data.slice(6)) as PanelEvent)
          buf = buf.slice(end + 2)
          end = buf.indexOf('\n\n')
        }
      }
    }
    catch {
      // dropped, refused or stopped: wait, then try again (unless stopped)
    }
    streaming.value = false
    if (!signal.aborted)
      await new Promise(r => setTimeout(r, 5000))
  }
}

export function usePanel() {
  const { api } = useApi()
  const { token, expired } = useAuth()

  async function refresh() {
    try {
      const [i, s] = await Promise.all([
        api<PanelInfo>('panel'),
        api<StateSnapshot>('state'),
      ])
      info.value = i
      state.value = s
      if (!schema.value && i.memory_map)
        schema.value = await api<Schema>('schema')
      loadError.value = null
    }
    catch (err) {
      loadError.value = (err as Error).message
    }
  }

  async function start() {
    if (started)
      return
    started = true
    streamAbort = new AbortController()
    await refresh()
    void stream(token, expired, () => void refresh(), streamAbort.signal)
    refresher = setInterval(refresh, 60_000) // power and anything the stream can't carry
  }

  /** Stops the stream and the refreshes, and forgets the panel: on signing out. */
  function stop() {
    streamAbort?.abort()
    streamAbort = null
    clearInterval(refresher)
    started = false
    info.value = null
    state.value = null
    schema.value = null
    recent.value = []
    loadError.value = null
  }

  /**
   * One of the panel's logs (schema.logs), newest first. With the service's archive, a page at a
   * time: `from`/`to` are panel dates (YYYY-MM-DD), `cursor` the previous page's `next`.
   */
  async function log(key: string, opts: { fresh?: boolean, from?: string, to?: string, cursor?: string, limit?: number } = {}): Promise<LogPage> {
    const q = new URLSearchParams({ log: key })
    if (opts.fresh)
      q.set('fresh', '1')
    for (const k of ['from', 'to', 'cursor'] as const) {
      if (opts[k])
        q.set(k, opts[k]!)
    }
    if (opts.limit)
      q.set('limit', String(opts.limit))
    return api(`log?${q}`)
  }

  return {
    info,
    state,
    schema,
    recent,
    streaming,
    loadError,
    start,
    stop,
    refresh,
    log,
  }
}
