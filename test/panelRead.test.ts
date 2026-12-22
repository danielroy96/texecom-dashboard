import { PiniaColada } from '@pinia/colada'
import { createPinia, disposePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, effectScope, nextTick, ref, toValue, watch } from 'vue'
import { CONFIG_KEY, useConfig } from '~/composables/useConfig'
import { useLogPages, usePanelRead, useSharedRead, useSnapshotDiff } from '~/composables/usePanelRead'

describe('answers kept between pages', () => {
  const api = vi.fn()
  let pinia: ReturnType<typeof createPinia>
  let app: ReturnType<typeof createApp>

  beforeEach(() => {
    vi.useFakeTimers()
    api.mockReset()
    for (const [key, value] of Object.entries({
      ref,
      computed,
      watch,
      toValue,
      CONFIG_KEY,
      useApi: () => ({ api }),
    }))
      vi.stubGlobal(key, value)
    pinia = createPinia()
    app = createApp({}).use(pinia).use(PiniaColada, {
      queryOptions: { gcTime: 30 * 60_000 },
    })
  })
  afterEach(() => {
    disposePinia(pinia)
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  /** Opens something on screen; `close` is leaving its page. */
  function open<T>(setup: () => T) {
    const scope = effectScope()
    const view = app.runWithContext(() => scope.run(setup)!)
    return {
      ...view,
      close: () => scope.stop(),
    }
  }
  const settle = () => vi.advanceTimersByTimeAsync(1)
  const config = () => app.runWithContext(() => useConfig())

  /** An answer that arrives when the test says so. */
  function later() {
    const answer = Promise.withResolvers<unknown>()
    api.mockReturnValueOnce(answer.promise)
    return async (value: unknown) => {
      answer.resolve(value)
      await settle()
    }
  }

  it('shows the last answer at once, but not as checked until it has been read again', async () => {
    api.mockResolvedValueOnce({ running: 'bell' })
    const first = open(() => usePanelRead('tests'))
    expect(first.loading.value).toBe(true)
    await settle()
    expect(first.checked.value).toBe(true)
    first.close()

    const answer = later()
    const again = open(() => usePanelRead('tests'))
    expect(again.data.value).toEqual({ running: 'bell' })
    expect(again.checked.value).toBe(false)
    expect(again.current.value).toBe(false)
    expect(api).toHaveBeenCalledTimes(2)
    await answer({ running: null })
    expect(again.data.value).toEqual({ running: null })
    expect(again.checked.value).toBe(true)
    expect(again.current.value).toBe(true)
  })

  it('keeps the last chime reading visible but unavailable for changes until a retry succeeds', async () => {
    const old = {
      areas: { 1: false },
      mapped: true,
      chime: true,
    }
    api.mockResolvedValueOnce(old)
    const page = open(() => usePanelRead('chime'))
    await settle()
    expect(page.current.value).toBe(true)
    const pending = Promise.withResolvers<unknown>()
    api.mockReturnValueOnce(pending.promise)
    const reading = page.refetch()
    expect(page.current.value).toBe(false)
    pending.reject(new Error('No reply'))
    await reading
    expect(page.data.value).toEqual(old)
    expect(page.current.value).toBe(false)
    api.mockResolvedValueOnce({
      ...old,
      areas: { 1: true },
    })
    await page.refetch()
    expect(page.current.value).toBe(true)
    expect(page.data.value?.areas?.[1]).toBe(true)
  })

  it('keeps the last answer when a read fails, with the error', async () => {
    api.mockResolvedValueOnce({ running: 'bell' }).mockRejectedValueOnce(new Error('Panel busy'))
    const page = open(() => usePanelRead('tests'))
    await settle()
    await page.refetch()
    expect(page.error.value?.message).toBe('Panel busy')
    expect(page.data.value).toEqual({ running: 'bell' })
    expect(page.checked.value).toBe(true)
    api.mockResolvedValueOnce({ running: null })
    await page.refetch()
    expect(page.error.value).toBeNull()
  })

  it('never lets a read from before a command replace the command\'s answer', async () => {
    api.mockResolvedValueOnce({ drift_seconds: 90 })
    const page = open(() => usePanelRead('clock'))
    await settle()
    const slow = later()
    void page.refetch()
    page.put({ drift_seconds: 0 } as never)
    await slow({ drift_seconds: 91 })
    expect(page.data.value).toEqual({ drift_seconds: 0 })
    expect(page.loading.value).toBe(false)
  })

  it('reads what is on screen again after a send or a dropped event stream', async () => {
    api.mockResolvedValue({ writes: [] })
    const page = open(() => usePanelRead('writes'))
    await settle()
    const left = open(() => usePanelRead('snapshots'))
    await settle()
    left.close()
    api.mockClear()
    config().changed('')
    await settle()
    expect(api.mock.calls.map(c => c[0])).toEqual(['writes'])
    await config().invalidate()
    expect(api).toHaveBeenCalledTimes(2)
    expect(page.checked.value).toBe(true)
  })

  it('forgets everything at sign-out, answers still on their way included', async () => {
    api.mockResolvedValueOnce({ snapshots: [] })
    const list = open(() => usePanelRead('snapshots'))
    await settle()
    const logs = open(() => useLogPages())
    const dates = { from: '', to: '' }
    logs.keep('system', dates, { log: 'system' } as never)
    expect(logs.last('system', dates)).toEqual({ log: 'system' })
    const slow = later()
    const clock = open(() => usePanelRead('clock'))
    config().clear()
    list.close()
    clock.put({ drift_seconds: 0 } as never) // the reply to a command sent before signing out
    await slow({ drift_seconds: 5 })
    clock.close()

    expect(logs.last('system', dates)).toBeUndefined()
    api.mockReturnValue(new Promise(() => {}))
    expect(open(() => usePanelRead('snapshots')).data.value).toBeUndefined()
    expect(open(() => usePanelRead('clock')).data.value).toBeUndefined()
  })

  it('drops alerts a minute after leaving, and keeps snapshots for longer', async () => {
    api.mockResolvedValue({ alarms: [] })
    const alerts = open(() => usePanelRead('alerts'))
    const snapshots = open(() => usePanelRead('snapshots'))
    await settle()
    alerts.close()
    snapshots.close()
    await vi.advanceTimersByTimeAsync(61_000)
    api.mockReturnValue(new Promise(() => {}))
    expect(open(() => usePanelRead('alerts')).data.value).toBeUndefined()
    expect(open(() => usePanelRead('snapshots')).data.value).toBeDefined()
  })

  it('shares one read of the alerts, except when looking for a change just made', async () => {
    api.mockResolvedValue({ area_flags: '00' })
    const card = open(() => usePanelRead('alerts'))
    const sounder = open(() => ({
      read: useSharedRead('alerts'),
    }))
    await Promise.all([
      sounder.read(0),
      settle(),
    ])
    expect(api).toHaveBeenCalledTimes(1)
    await sounder.read(30_000)
    expect(api).toHaveBeenCalledTimes(1)
    const before = later() // the card's read, sent before the key was pressed
    void card.refetch()
    api.mockResolvedValue({ area_flags: '80' })
    expect(await sounder.read()).toEqual({ area_flags: '80' })
    expect(api).toHaveBeenCalledTimes(3)
    await before({ area_flags: '00' })
    expect(card.data.value).toEqual({ area_flags: '80' })
  })

  it('compares each pair of snapshots once, and never shows one pair\'s answer for another', async () => {
    const pair = ref<{ from: number, to: number } | undefined>()
    const page = open(() => useSnapshotDiff(() => pair.value))
    await settle()
    expect(api).not.toHaveBeenCalled()
    const slow = later()
    pair.value = { from: 1, to: 2 }
    await nextTick()
    api.mockResolvedValueOnce({
      changes: ['2 to 3'],
    })
    pair.value = { from: 2, to: 3 }
    await nextTick()
    expect(page.data.value).toBeUndefined()
    await settle()
    await slow({
      changes: ['1 to 2'],
    })
    expect(page.data.value).toEqual({
      changes: ['2 to 3'],
    })
    page.close()
    open(() => useSnapshotDiff(() => ({ from: 2, to: 3 })))
    await settle()
    expect(api).toHaveBeenCalledTimes(2)
  })
})
