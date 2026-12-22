import type { LiveEvent, LogPage, PanelEvent, PanelInfo, Schema, StateSnapshot } from '~/utils/types'

// One live view of the panel for the whole app: identity, Connect state, the memory map's
// schema, and the gateway's event stream (kept running, reconnecting on its own).

const info = shallowRef<PanelInfo | null>(null)
const state = ref<StateSnapshot | null>(null)
const schema = shallowRef<Schema | null>(null)
const recent = ref<Array<LiveEvent & { at: Date }>>([])
const updatedAt = ref(0)
const streaming = ref(false)
const connecting = ref(false)
const refreshing = ref(false)
const loadError = ref<string | null>(null)
const schemaError = ref<string | null>(null)
const readingSchema = ref(false)
let schemaRequest: Promise<Schema> | undefined
let started = false
let revision = 0
type Reading = Exclude<PanelEvent, { type: 'config' }>
// Keep status changes as well as activity that arrives during a state read. Only the
// activity belongs in the live feed, and it can be longer than the feed's 50 rows.
let duringRead: Reading[] | undefined
let streamAbort: AbortController | null = null
let refresher: ReturnType<typeof setInterval> | undefined
const configListeners = new Set<(resource: string, changed?: number[]) => void>()

function apply(ev: PanelEvent, refresh: () => Promise<void>) {
  if (ev.type === 'config') { // settings read again: for the pages showing them, not the live list
    configListeners.forEach(fn => fn(ev.resource, ev.error ? undefined : ev.items))
    return
  }
  if (ev.type === 'status') {
    if (!ev.link) {
      // A request sent before the link went down cannot bring the panel back online.
      revision++
      refreshing.value = false
      duringRead = undefined
      if (state.value)
        state.value.link = false
      return
    }
    if ((!state.value?.link || !info.value?.link) && !refreshing.value) {
      // The panel is back. Wait for a full reading (zones and controls included).
      void refresh()
    }
  }
  else {
    recent.value = [
      {
        ...ev,
        at: new Date(),
      },
      ...recent.value,
    ].slice(0, 50)
  }
  duringRead?.push(ev)
  updateState(ev)
}

function updateState(ev: Reading) {
  const s = state.value
  if (!s)
    return
  if (ev.type === 'status') {
    s.areas = ev.areas
    s.conditions = ev.conditions
  }
  else if (ev.type === 'zone' && s.zones[ev.zone]) {
    // The event's `type` is "zone", not the zone's type: keep the zone's own.
    const { type: _event, zone, ...live } = ev
    s.zones[zone] = {
      ...s.zones[zone]!,
      ...live,
    }
  }
  else if (ev.type === 'area') {
    const area = s.areas[ev.area] ??= { state: null, ready: null, reset_required: null }
    area.state = ev.state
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
async function stream(token: () => Promise<string>, expired: () => void, reconnected: () => Promise<void>, signal: AbortSignal, retrying: boolean) {
  let reconnect = retrying
  while (!signal.aborted) {
    // The service sends a keepalive every 15 s. A half-open connection may never
    // throw, for example when the tablet wakes on a different network.
    const attempt = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    function watchStream() {
      clearTimeout(timer)
      timer = setTimeout(() => attempt.abort(), 35_000)
    }
    try {
      watchStream()
      const res = await fetch('/api/events', {
        headers: { Authorization: `Bearer ${await token()}` },
        signal: AbortSignal.any([signal, attempt.signal]),
      })
      if (signal.aborted)
        return
      if (res.status === 401) {
        expired()
        return
      }
      if (!res.ok || !res.body)
        throw new Error(`event stream: ${res.status}`)
      if (reconnect)
        configListeners.forEach(fn => fn('')) // config events may have been missed meanwhile
      if (reconnect || !updatedAt.value)
        await reconnected()
      if (signal.aborted)
        return
      connecting.value = false
      streaming.value = true
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
      let buf = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done || signal.aborted)
          break
        watchStream()
        buf += value
        let end = buf.indexOf('\n\n')
        while (end >= 0) {
          const data = buf.slice(0, end).split('\n').find(l => l.startsWith('data: '))
          if (data)
            apply(JSON.parse(data.slice(6)) as PanelEvent, reconnected)
          buf = buf.slice(end + 2)
          end = buf.indexOf('\n\n')
        }
      }
    }
    catch {
      // dropped, refused or stopped: wait, then try again (unless stopped)
    }
    finally {
      clearTimeout(timer)
      attempt.abort()
    }
    if (signal.aborted)
      return
    connecting.value = false
    streaming.value = false
    reconnect = true
    await new Promise(r => setTimeout(r, 5000))
  }
}

export function usePanel() {
  const { api } = useApi()
  const { token, expired } = useAuth()

  // Settings and live status fail independently. An unavailable memory map must
  // neither hold up the first status nor block the stream and live controls.
  async function readSchema() {
    if (schema.value || schemaRequest || (info.value && !info.value.memory_map))
      return
    readingSchema.value = true
    const request = api<Schema>('schema', { timeout: 20_000, retry: 0 })
    schemaRequest = request
    try {
      const answer = await request
      if (request === schemaRequest) {
        schema.value = answer
        schemaError.value = null
      }
    }
    catch (err) {
      if (request === schemaRequest)
        schemaError.value = explainError(err)
    }
    finally {
      if (request === schemaRequest) {
        readingSchema.value = false
        schemaRequest = undefined
      }
    }
  }

  async function refresh() {
    const request = ++revision
    const updates: Reading[] = []
    duringRead = updates
    refreshing.value = true
    void readSchema()
    try {
      const [i, s] = await Promise.all([
        api<PanelInfo>('panel', { timeout: 12_000, retry: 0 }),
        api<StateSnapshot>('state', { timeout: 12_000, retry: 0 }),
      ])
      if (request !== revision)
        return
      const recovered = state.value && (!state.value.link || !info.value?.link || loadError.value)
      const mapped = !!info.value?.memory_map
      info.value = i
      if (i.link && s.link) {
        if (recovered)
          configListeners.forEach(fn => fn(''))
        updatedAt.value = Date.now()
      }
      // A service starting up can answer with empty areas and zones. Preserve
      // the last complete reading until the panel is connected again.
      if ((i.link && s.link) || !state.value)
        state.value = s
      else
        state.value.link = false
      for (const ev of updates)
        updateState(ev)
      loadError.value = null
      if (i.memory_map && !mapped)
        void readSchema() // the service may have identified the panel during this read
    }
    catch (err) {
      if (request === revision)
        loadError.value = explainError(err)
    }
    finally {
      if (request === revision) {
        refreshing.value = false
        duringRead = undefined
      }
    }
  }

  function connect(retrying = false) {
    streamAbort?.abort()
    streamAbort = new AbortController()
    void stream(token, expired, refresh, streamAbort.signal, retrying)
  }

  async function retry() {
    if (!streaming.value && !connecting.value && started) {
      connecting.value = true
      connect(true)
      return // the new stream checks for missed events and reads the full status
    }
    await refresh()
  }

  async function start() {
    if (started)
      return
    started = true
    connecting.value = true
    await refresh()
    if (!started || streamAbort)
      return
    connect()
    refresher = setInterval(refresh, 60_000) // power and anything the stream can't carry
  }

  /** Stops the stream and the refreshes, and forgets the panel: on signing out. */
  function stop() {
    revision++
    streamAbort?.abort()
    streamAbort = null
    clearInterval(refresher)
    started = false
    schemaRequest = undefined
    duringRead = undefined
    connecting.value = false
    refreshing.value = false
    readingSchema.value = false
    schemaError.value = null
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
    connecting,
    refreshing,
    schemaError,
    readingSchema,
    readSchema,
    retry,
    updatedAt,
    loadError,
    start,
    stop,
    refresh,
    log,
  }
}
