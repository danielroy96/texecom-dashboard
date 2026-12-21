import type { LiveEvent, LogPage, PanelEvent, PanelInfo, Schema, StateSnapshot } from '~/utils/types'

// One live view of the panel for the whole app: identity, Connect state, the memory map's
// schema, and the gateway's event stream (kept running, reconnecting on its own).

const info = shallowRef<PanelInfo | null>(null)
const state = ref<StateSnapshot | null>(null)
const schema = shallowRef<Schema | null>(null)
const recent = ref<Array<LiveEvent & { at: Date }>>([])
const updatedAt = ref(0)
const streaming = ref(false)
const loadError = ref<string | null>(null)
let started = false
let revision = 0
let streamAbort: AbortController | null = null
let refresher: ReturnType<typeof setInterval> | undefined
const configListeners = new Set<(resource: string, changed?: number[]) => void>()

function apply(ev: PanelEvent) {
  if (ev.type === 'config') { // settings read again: for the pages showing them, not the live list
    configListeners.forEach(fn => fn(ev.resource, ev.error ? undefined : ev.items))
    return
  }
  recent.value = [
    {
      ...ev,
      at: new Date(),
    },
    ...recent.value,
  ].slice(0, 50)
  updateState(ev)
}

function updateState(ev: LiveEvent) {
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
    s.conditions.mains = ev.mains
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
async function stream(token: () => Promise<string>, expired: () => void, reconnected: () => Promise<void>, signal: AbortSignal) {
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
      if (connects > 0)
        configListeners.forEach(fn => fn('')) // config events may have been missed meanwhile
      if (connects++ > 0 || !updatedAt.value)
        await reconnected()
      if (signal.aborted)
        return
      streaming.value = true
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
    if (signal.aborted)
      return
    streaming.value = false
    await new Promise(r => setTimeout(r, 5000))
  }
}

export function usePanel() {
  const { api } = useApi()
  const { token, expired } = useAuth()

  async function refresh() {
    const request = ++revision
    const previous = recent.value[0]
    try {
      // The schema (190 KB) comes with them the first time rather than after: it fails until
      // the service knows the panel's memory map, and is asked for again below then.
      const [i, s, early] = await Promise.all([
        api<PanelInfo>('panel'),
        api<StateSnapshot>('state'),
        schema.value
          ? null
          : api<Schema>('schema').catch(() => null),
      ])
      if (request !== revision)
        return
      if (i.link && s.link)
        updatedAt.value = Date.now()
      info.value = i
      state.value = s
      // Keep events received while the state request was in flight, especially arming.
      const index = previous
        ? recent.value.indexOf(previous)
        : -1
      for (const ev of recent.value.slice(0, index < 0
        ? undefined
        : index).reverse())
        updateState(ev)
      if (!schema.value && i.memory_map) {
        const fresh = early ?? await api<Schema>('schema')
        if (request !== revision)
          return
        schema.value = fresh
      }
      loadError.value = null
    }
    catch (err) {
      if (request === revision)
        loadError.value = (err as Error).message
    }
  }

  async function start() {
    if (started)
      return
    started = true
    streamAbort = new AbortController()
    const signal = streamAbort.signal
    await refresh()
    if (signal.aborted)
      return
    void stream(token, expired, refresh, signal)
    refresher = setInterval(refresh, 60_000) // power and anything the stream can't carry
  }

  /** Stops the stream and the refreshes, and forgets the panel: on signing out. */
  function stop() {
    revision++
    streamAbort?.abort()
    streamAbort = null
    clearInterval(refresher)
    started = false
    updatedAt.value = 0
    streaming.value = false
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

  /**
   * Call fn each time the service has read a resource's settings again, with the items that
   * changed (none, often). An empty resource, or no list, means any may have.
   */
  function onConfigRead(fn: (resource: string, changed?: number[]) => void) {
    configListeners.add(fn)
    return () => configListeners.delete(fn)
  }

  return {
    onConfigRead,
    info,
    state,
    schema,
    recent,
    streaming,
    updatedAt,
    loadError,
    start,
    stop,
    refresh,
    log,
  }
}
