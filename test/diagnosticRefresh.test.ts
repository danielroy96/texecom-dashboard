import { useDocumentVisibility } from '@vueuse/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, onScopeDispose, shallowRef, watch } from 'vue'
import { useDiagnosticRefresh } from '~/composables/useDiagnosticRefresh'

vi.mock('@vueuse/core', () => ({
  useDocumentVisibility: vi.fn(),
}))

describe('automatic diagnostic reads', () => {
  const visibility = shallowRef<DocumentVisibilityState>('visible')
  const recent = shallowRef<{ type: string }[]>([])
  const read = vi.fn()
  const unsubscribe = vi.fn()
  let notify: (resource: string, items?: number[]) => void
  let page: ReturnType<typeof effectScope>

  beforeEach(() => {
    vi.useFakeTimers()
    visibility.value = 'visible'
    recent.value = []
    vi.mocked(useDocumentVisibility).mockReturnValue(visibility)
    vi.stubGlobal('watch', watch)
    vi.stubGlobal('onMounted', (fn: () => void) => fn())
    vi.stubGlobal('onBeforeUnmount', onScopeDispose)
    vi.stubGlobal('usePanel', () => ({
      recent,
      onConfigRead(fn: typeof notify) {
        notify = fn
        return unsubscribe
      },
    }))
    page = effectScope()
    page.run(() => useDiagnosticRefresh(['zones', 'expanders'], read))
  })

  afterEach(() => {
    page.stop()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it('defers repeated reads in a hidden tab and catches up only once', async () => {
    visibility.value = 'hidden'
    vi.advanceTimersByTime(180_000)
    notify('zones', [9])
    recent.value = [
      { type: 'zone' },
    ]
    await nextTick()
    expect(read).not.toHaveBeenCalled()
    visibility.value = 'visible'
    await nextTick()
    vi.advanceTimersByTime(3000)
    expect(read).toHaveBeenCalledTimes(1)
    visibility.value = 'hidden'
    await nextTick()
    visibility.value = 'visible'
    await nextTick()
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('reads changed settings and leaves a reconnect to the shared cache', () => {
    notify('')
    notify('users', [5])
    notify('zones', [])
    expect(read).not.toHaveBeenCalled()
    notify('expanders', [1])
    notify('zones')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('waits for an event burst to settle and stops reading when the page closes', async () => {
    vi.advanceTimersByTime(60_000)
    expect(read).toHaveBeenCalledTimes(1)
    for (const type of ['zone', 'log', 'zone']) {
      recent.value = [
        { type },
      ]
      await nextTick()
      vi.advanceTimersByTime(1500)
    }
    expect(read).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(500)
    expect(read).toHaveBeenCalledTimes(2)
    recent.value = [
      { type: 'zone' },
    ]
    await nextTick()
    page.stop()
    vi.advanceTimersByTime(120_000)
    expect(read).toHaveBeenCalledTimes(2)
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
})
