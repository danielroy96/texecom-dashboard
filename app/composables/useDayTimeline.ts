import type { Armed, Bounds } from '~/utils/dayTimeline'
import type { LogEntry } from '~/utils/types'
import { parseDate } from '@internationalized/date'
import { useQuery } from '@pinia/colada'
import { watchDebounced } from '@vueuse/core'

/** The panel log and Home Assistant's recorder are independent. Either can be missing. */
export function useDayTimeline(day: Ref<string>, zone: Ref<string>, bounds: Ref<Bounds>) {
  const { state, info, log, recent } = usePanel()
  const live = useLivePanel()
  const areaName = useAreaName()
  const { history } = useHomeAssistant()
  const entities = useAlarmEntities()
  const zones = computed(() => Object.entries(state.value?.zones ?? {}).map(([n, z]) => ({
    n: Number(n),
    name: z.name || `Zone ${n}`,
    areas: z.areas,
    entity: entities.data.value?.[zoneEntity(Number(n))],
  })))
  const ids = computed(() => zones.value.flatMap(z => z.entity ?? []))

  let syncDay = ''
  const logQuery = useQuery(() => {
    const chosen = day.value
    return {
      key: [CONFIG_KEY, 'timeline', 'log', chosen],
      query: async () => {
        const fresh = syncDay === chosen
        syncDay = ''
        const dates = {
          from: parseDate(chosen).subtract({ days: LOOK_BACK_DAYS }).toString(),
          to: chosen,
        }
        const entries: LogEntry[] = []
        let cursor = ''
        let archive = false
        let lastSync = 0
        for (let i = 0; i < 10; i++) {
          // Without an archive the service returns the whole panel ring.
          // Filter it locally and never mix it into a paged archive read.
          const page = checkedLogPage(await log('system', {
            ...dates,
            limit: 200,
            fresh: fresh && !cursor,
            ...(cursor && { cursor }),
          }), 'system', { from: '', to: '' }, !!cursor)
          archive = page.archive
          lastSync = Date.parse(page.read_at ?? '') || 0
          entries.push(...page.entries.filter((e) => {
            const date = e.panel_time?.slice(0, 10)
            return date >= dates.from && date <= chosen
          }))
          cursor = page.archive
            ? page.next ?? ''
            : ''
          if (!cursor)
            break
        }
        // The service adds events between full log reads. When the panel
        // is offline neither source can account for the time since.
        const offline = info.value?.link === false || state.value?.link === false
        const through = archive && offline
          ? Math.max(lastSync, entries.length
              ? panelMoment(entries[0]!.panel_time, zone.value) || 0
              : 0)
          : undefined
        return {
          entries,
          archive,
          partial: !!cursor || !archive,
          through,
          read: Date.now(),
        }
      },
      staleTime: 0,
      enabled: !!info.value,
    }
  })

  const historyQuery = useQuery(() => {
    const requested = ids.value
    const { from, to } = bounds.value
    return {
      key: [
        CONFIG_KEY,
        'ha',
        'day',
        day.value,
        zone.value,
        requested.join(),
      ],
      query: async () => {
        const end = Math.min(to, Date.now())
        const states = await history(requested, from, end)
        return { states, end }
      },
      staleTime: 60_000,
      enabled: entities.available && requested.length > 0,
    }
  })

  const loading = computed(() => logQuery.isLoading.value || entities.isLoading.value || historyQuery.isLoading.value)
  const logError = computed(() => logQuery.error.value?.message)
  const zoneError = computed(() => (entities.error.value ?? historyQuery.error.value)?.message)
  const panel = computed(() => logQuery.data.value)
  const recorder = computed(() => ids.value.length ? historyQuery.data.value : undefined)
  // Stop at the read, rather than extending a zone's last known value into the future.
  const until = computed(() => Math.min(bounds.value.to, Math.max(panel.value?.read ?? 0, recorder.value?.end ?? 0) || Date.now()))
  const entries = computed(() => panel.value?.entries ?? [])
  const current: Record<string, Armed | 'disarmed'> = {
    disarmed: 'disarmed',
    arming: 'disarmed',
    armed_home: 'part',
    armed_away: 'armed',
  }
  const areas = computed(() => {
    const result = panel.value
    if (!result)
      return []
    return areasInUse(state.value).map(a => ({
      n: a.n,
      name: areaName(a.n),
      spans: armedSpans(entries.value, a.n, zone.value, bounds.value, result.read, live.value
        ? current[a.state ?? '']
        : undefined, result),
    }))
  })
  // A live area update and its log record can arrive slightly apart.
  watchDebounced([
    () => areasInUse(state.value).map(a => a.state).join(),
    () => recent.value.find(e => e.type === 'log'),
    () => state.value?.link,
  ], () => {
    if (live.value && !document.hidden && Date.now() < bounds.value.to && !logQuery.isLoading.value)
      void logQuery.refetch()
  }, { debounce: 1000, maxWait: 5000 })
  const events = computed(() => dayMarks(entries.value, zone.value, bounds.value).filter(e => e.at < until.value))
  const rows = computed(() => {
    const result = recorder.value
    if (!result)
      return []
    return zones.value.map((z) => {
      const states = z.entity
        ? result.states[z.entity] ?? []
        : []
      const { on, unknown } = activeSpans(states, bounds.value, result.end)
      return {
        ...z,
        on,
        unknown,
        known: on.length > 0 || states.some(s => s.s === 'off' && Number.isFinite(s.lu) && s.lu * 1000 < result.end),
        armed: areas.value.filter(a => z.areas & (1 << (a.n - 1))).flatMap(a => a.spans.filter(s => s.state !== 'unknown')),
      }
    })
  })

  const zoneNote = computed(() => {
    if (!entities.available)
      return 'Sign in with Home Assistant to see zone activity.'
    if (loading.value || zoneError.value || !zones.value.length)
      return ''
    if (!ids.value.length)
      return 'Home Assistant has no enabled zone sensors for this panel.'
    if (!rows.value.some(r => r.known))
      return 'Home Assistant has no recorded zone states for this day.'
    return ''
  })

  function refresh(manual = false) {
    if (manual && info.value?.link && state.value?.link !== false)
      syncDay = day.value
    void logQuery.refetch()
    if (!entities.available)
      return
    if (entities.error.value || !ids.value.length)
      void entities.refetch()
    else
      void historyQuery.refetch()
  }

  return {
    loading,
    logError,
    zoneError,
    zoneNote,
    panel,
    recorder,
    areas,
    events,
    rows,
    until,
    refresh,
  }
}
