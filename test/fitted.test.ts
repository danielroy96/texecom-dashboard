import { PiniaColada } from '@pinia/colada'
import { createPinia, disposePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, effectScope, nextTick, ref, shallowRef, toValue, watch } from 'vue'
import { CONFIG_KEY, useConfig, useConfigItems } from '~/composables/useConfig'
import { useDiagnosticQuery } from '~/composables/useDiagnosticQuery'
import { useFitted } from '~/composables/useFitted'
import { useLinked } from '~/composables/useLinked'
import { networkDeviceInUse } from '~/utils/diagnostics'
import { wirelessLearned } from '~/utils/format'

describe('shared panel settings', () => {
  afterEach(() => vi.unstubAllGlobals())

  // Use real cache invalidation: a config event can cancel an outstanding
  // read before the service's first answer reaches the sidebar.
  function setup() {
    const api = vi.fn()
    const schema = shallowRef<{ resources: { key: string }[] } | null>(null)
    const runtime = {
      ref,
      computed,
      watch,
      toValue,
      wirelessLearned,
      networkDeviceInUse,
      CONFIG_KEY,
      useConfig,
      useConfigItems,
      useDiagnosticQuery,
      useApi: () => ({ api }),
      usePanel: () => ({ schema }),
      useChanges: () => ({
        savedAt: ref(0),
        current: (_: string, item: { values: Record<string, number> }, field: string) => item.values[field],
      }),
      notePanelValues: vi.fn(),
    }
    for (const [key, value] of Object.entries(runtime))
      vi.stubGlobal(key, value)

    const pinia = createPinia()
    const app = createApp({}).use(pinia).use(PiniaColada)
    const scope = effectScope()
    const view = app.runWithContext(() => scope.run(() => ({
      fitted: useFitted(),
      config: useConfig(),
      linked: useLinked(),
    }))!)
    const load = (...keys: string[]) => {
      schema.value = {
        resources: keys.map(key => ({ key })),
      }
      return nextTick()
    }
    return {
      ...view,
      api,
      load,
      schema,
      openSettings: (key: string) => app.runWithContext(() => scope.run(() => useConfigItems(key))!),
      openDevices: () => app.runWithContext(() => scope.run(() => useDiagnosticQuery('devices'))!),
      stop() {
        scope.stop()
        disposePinia(pinia)
      },
    }
  }

  it('recovers a missed background check once, shared between views, without forcing a panel read', async ({ onTestFinished }) => {
    vi.useFakeTimers()
    onTestFinished(() => vi.useRealTimers())
    const { api, openSettings, stop } = setup()
    onTestFinished(stop)
    const old = { stale: true, checking: true, items: [] }
    api.mockResolvedValueOnce(old).mockResolvedValueOnce({
      items: [
        {
          number: 1,
          values: { entry_time: 45 },
        },
      ],
    })
    const a = openSettings('areas')
    const b = openSettings('areas')
    await vi.advanceTimersByTimeAsync(1000)
    expect(a.checking.value).toBe(true)
    expect(api).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(b.stale.value).toBe(false)
    expect(a.items.value[0]?.values.entry_time).toBe(45)
    expect(api.mock.calls.map(args => args[0])).toEqual(['config/areas?stale=1', 'config/areas?stale=1'])
  })

  it('does not poll a busy panel or repeat a successful config event', async ({ onTestFinished }) => {
    vi.useFakeTimers()
    onTestFinished(() => vi.useRealTimers())
    const { api, config, openSettings, stop } = setup()
    onTestFinished(stop)
    api.mockResolvedValue({ stale: true, checking: true, items: [] })
    const areas = openSettings('areas')
    await vi.advanceTimersByTimeAsync(10000)
    expect(api).toHaveBeenCalledTimes(2)
    expect(areas.checking.value).toBe(true)
    const zones = openSettings('zones')
    await vi.advanceTimersByTimeAsync(10)
    api.mockResolvedValue({ items: [] })
    config.changed('zones')
    await vi.advanceTimersByTimeAsync(5000)
    expect(zones.checking.value).toBe(false)
    expect(api).toHaveBeenCalledTimes(4)
  })

  it('follows a new test call schedule after Read again and forgets it at sign-out', async ({ onTestFinished }) => {
    const { linked, config, api, stop } = setup()
    onTestFinished(stop)
    const schedule = computed(() => linked.value({ resource: 'system_config', number: 1, field: 'test_call' }))
    const read = (test_call: number) => ({
      items: [
        {
          number: 1,
          values: { test_call },
        },
      ],
    })
    api.mockResolvedValueOnce(read(0)).mockResolvedValueOnce(read(1))
    expect(schedule.value).toBeUndefined()
    await vi.waitFor(() => expect(schedule.value).toBe(0))
    await config.readAgain('system_config')
    expect(schedule.value).toBe(1)
    expect(api).toHaveBeenCalledTimes(2)
    config.clear()
    expect(schedule.value).toBeUndefined()
    expect(api).toHaveBeenCalledTimes(2)
  })

  it('recovers when the panel finishes reading wireless during the initial request', async ({ onTestFinished }) => {
    const { fitted, config, api, load, stop } = setup()
    onTestFinished(stop)
    const first = Promise.withResolvers<unknown>()
    api.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ items: [] })
    expect(api).not.toHaveBeenCalled()
    await load('wireless')
    expect(api).toHaveBeenCalledTimes(1)
    expect(fitted.isHidden('wireless')).toBe(false)
    config.changed('wireless')
    expect(api.mock.calls[0]![1].signal.aborted).toBe(true)
    await vi.waitFor(() => expect(fitted.isHidden('wireless')).toBe(true))
    const learned = {
      values: { device_id: 1, device_type: 1 },
    }
    first.resolve({
      items: [learned],
    })
    await first.promise
    await nextTick()
    expect(fitted.isHidden('wireless')).toBe(true)
    api.mockResolvedValueOnce({
      items: [learned],
    })
    config.changed('wireless')
    await vi.waitFor(() => expect(fitted.isHidden('wireless')).toBe(false))
  })

  it('shares the initial read and keeps the same directory until the hardware changes', async ({ onTestFinished }) => {
    const { fitted, api, load, openDevices, stop } = setup()
    onTestFinished(stop)
    const first = Promise.withResolvers<unknown>()
    api.mockReturnValueOnce(first.promise)
    await load('expanders')
    const page = openDevices()
    const network = (present: boolean) => ({
      status_mapped: true,
      expanders: [
        {
          status: { present },
        },
      ],
    })
    first.resolve(network(false))
    await vi.waitFor(() => expect(fitted.isHidden('expanders')).toBe(true))
    expect(api).toHaveBeenCalledTimes(1)
    const directory = fitted.hidden.value
    api.mockResolvedValueOnce(network(false))
    await page.refetch()
    expect(fitted.hidden.value).toBe(directory)
    api.mockResolvedValueOnce(network(true))
    await page.refetch()
    expect(fitted.isHidden('expanders')).toBe(false)
  })

  it('forgets the previous panel at sign-out and leaves unknown settings visible', async ({ onTestFinished }) => {
    const { fitted, config, api, load, schema, stop } = setup()
    onTestFinished(stop)
    const unused = {
      values: { protocol: 0 },
    }
    api.mockResolvedValueOnce({
      items: [unused],
    })
    await load('arcs')
    await vi.waitFor(() => expect(fitted.isHidden('event_reports')).toBe(true))
    schema.value = null
    config.clear()
    await nextTick()
    expect(fitted.hidden.value.size).toBe(0)
    api.mockRejectedValueOnce(new Error('Panel unavailable'))
    await load('arcs')
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(2))
    expect(fitted.hidden.value.size).toBe(0)
  })
})
