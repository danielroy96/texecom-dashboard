import type { StateSnapshot } from '~/utils/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import { explainError } from '~/utils/errors'

const conditions = { mains: true, faults: [], tampers: [] }
const areas = {
  1: { state: 'disarmed', ready: true, reset_required: false },
}
function snapshot(link = true): StateSnapshot {
  return {
    link,
    areas: structuredClone(areas),
    zones: {
      9: {
        name: 'Front door',
        type: 1,
        type_name: 'Entry/Exit 1',
        active: false,
        areas: 1,
      },
    },
    users: {},
    conditions: structuredClone(conditions),
    power: null,
    panel: null,
  }
}

describe('the live panel connection', () => {
  let panel: ReturnType<typeof import('~/composables/usePanel').usePanel>
  let events: ReadableStreamDefaultController<Uint8Array>
  const read = vi.fn()
  const settings = vi.fn()
  const connect = vi.fn()
  const settle = () => vi.advanceTimersByTimeAsync(1)
  async function event(ev: object) {
    events.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(ev)}\n\n`))
    await settle()
  }

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.resetModules()
    read.mockReset().mockImplementation(() => Promise.resolve(snapshot()))
    settings.mockReset().mockResolvedValue({ resources: [] })
    connect.mockReset().mockImplementation((_url: string, options: { signal: AbortSignal }) => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          events = controller
          options.signal.addEventListener('abort', () => controller.error(new Error('closed')))
        },
      })
      return Promise.resolve(new Response(stream))
    })
    const api = (key: string) => {
      if (key === 'state')
        return read()
      if (key === 'schema')
        return settings()
      return Promise.resolve({ link: true, memory_map: {} })
    }
    vi.stubGlobal('ref', ref)
    vi.stubGlobal('shallowRef', shallowRef)
    vi.stubGlobal('useApi', () => ({ api }))
    vi.stubGlobal('useAuth', () => ({
      token: async () => 'test',
      expired: vi.fn(),
    }))
    vi.stubGlobal('explainError', explainError)
    vi.stubGlobal('fetch', connect)
    panel = (await import('~/composables/usePanel')).usePanel()
  })
  afterEach(() => {
    panel.stop()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('shows the panel independently of delayed or unavailable settings, then retries only the settings', async () => {
    const slow = Promise.withResolvers<unknown>()
    settings.mockReturnValueOnce(slow.promise)
    await panel.start()
    await settle()
    expect(panel.streaming.value).toBe(true)
    expect(panel.state.value?.link).toBe(true)
    expect(panel.readingSchema.value).toBe(true)
    slow.reject(new Error('Settings unavailable'))
    await settle()
    expect(panel.loadError.value).toBeNull()
    expect(panel.schemaError.value).toBe('Settings unavailable')
    await panel.readSchema()
    expect(panel.schema.value?.resources).toEqual([])
    expect(panel.schemaError.value).toBeNull()
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('preserves readiness, faults and area events received during a full status read', async () => {
    await panel.start()
    await settle()
    const slow = Promise.withResolvers<unknown>()
    read.mockReturnValueOnce(slow.promise)
    const updating = panel.refresh()
    await event({
      type: 'status',
      link: true,
      areas: {
        1: { ...areas[1], ready: false },
      },
      conditions: {
        ...conditions,
        faults: ['Low Battery'],
      },
    })
    expect(panel.recent.value).toHaveLength(0)
    await event({ type: 'area', area: 1, state: 'arming' })
    slow.resolve(snapshot())
    await updating
    expect(panel.state.value?.areas[1]).toMatchObject({ state: 'arming', ready: false })
    expect(panel.state.value?.conditions.faults).toEqual(['Low Battery'])
    expect(panel.recent.value).toHaveLength(1)
  })

  it('keeps controls offline after a late reply until the reconnect has a new snapshot', async () => {
    const changed = vi.fn()
    panel.onConfigRead(changed)
    await panel.start()
    await settle()
    const late = Promise.withResolvers<unknown>()
    read.mockReturnValueOnce(late.promise)
    const update = panel.refresh()
    await event({
      type: 'status',
      link: false,
      areas,
      conditions,
    })
    late.resolve(snapshot())
    await update
    expect(panel.state.value?.link).toBe(false)
    const fresh = Promise.withResolvers<unknown>()
    read.mockReturnValueOnce(fresh.promise)
    await event({
      type: 'status',
      link: true,
      areas,
      conditions,
    })
    expect(panel.state.value?.link).toBe(false)
    expect(panel.refreshing.value).toBe(true)
    fresh.resolve(snapshot())
    await settle()
    expect(panel.state.value?.link).toBe(true)
    expect(changed).toHaveBeenCalledWith('')
  })

  it('retains last known zones during an offline service restart', async () => {
    await panel.start()
    const when = panel.updatedAt.value
    read.mockResolvedValueOnce({
      ...snapshot(false),
      zones: {},
    })
    await panel.refresh()
    expect(panel.state.value?.link).toBe(false)
    expect(panel.state.value?.zones[9]?.name).toBe('Front door')
    expect(panel.updatedAt.value).toBe(when)
  })

  it('detects a stalled stream and checks the panel again after reconnecting', async () => {
    await panel.start()
    await settle()
    expect(panel.streaming.value).toBe(true)
    await vi.advanceTimersByTimeAsync(35_000)
    expect(panel.streaming.value).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(panel.streaming.value).toBe(true)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('treats a manual retry as a reconnect even while the last snapshot is recent', async () => {
    const changed = vi.fn()
    panel.onConfigRead(changed)
    await panel.start()
    await settle()
    events.close()
    await settle()
    const fresh = Promise.withResolvers<unknown>()
    read.mockReturnValueOnce(fresh.promise)
    await panel.retry()
    await settle()
    expect(changed).toHaveBeenCalledWith('')
    expect(panel.streaming.value).toBe(false)
    fresh.resolve(snapshot())
    await settle()
    expect(panel.streaming.value).toBe(true)
    await vi.advanceTimersByTimeAsync(6000)
    expect(connect).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('discards all delayed replies on sign-out', async () => {
    const slow = Promise.withResolvers<unknown>()
    settings.mockReturnValueOnce(slow.promise)
    read.mockReturnValueOnce(slow.promise)
    const loading = panel.start()
    panel.stop()
    slow.resolve(snapshot())
    await loading
    expect(panel.state.value).toBeNull()
    expect(panel.schema.value).toBeNull()
    expect(connect).not.toHaveBeenCalled()
  })
})
