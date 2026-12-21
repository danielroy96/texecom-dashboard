import { expect, it, vi } from 'vitest'
import { ref, shallowRef } from 'vue'

it('keeps mains and voltage together when a power event arrives during a state refresh', async ({ onTestFinished }) => {
  const snapshot = () => ({
    link: true,
    power: null,
    conditions: { mains: true },
  })
  const api = vi.fn(async (path: string) => path === 'state'
    ? snapshot()
    : { link: true })
  let events!: ReadableStreamDefaultController<Uint8Array>
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      events = controller
    },
  })
  function send(mains: boolean | null, voltage: number) {
    const event = { type: 'power', mains, panel_voltage: voltage }
    events.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`))
  }
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('shallowRef', shallowRef)
  vi.stubGlobal('useApi', () => ({ api }))
  vi.stubGlobal('useAuth', () => ({
    token: async () => '',
  }))
  vi.stubGlobal('fetch', async (_: string, { signal }: RequestInit) => {
    signal?.addEventListener('abort', () => events.close())
    return new Response(stream)
  })

  const { usePanel } = await import('~/composables/usePanel')
  const panel = usePanel()
  onTestFinished(() => {
    panel.stop()
    vi.unstubAllGlobals()
  })
  await panel.start()
  const pending = Promise.withResolvers<ReturnType<typeof snapshot>>()
  api.mockImplementationOnce(async () => ({ link: true })).mockReturnValueOnce(pending.promise)
  const refresh = panel.refresh()
  send(false, 12.5)
  await vi.waitFor(() => expect(panel.state.value?.power?.panel_voltage).toBe(12.5))
  expect(panel.state.value?.conditions.mains).toBe(false)
  pending.resolve(snapshot())
  await refresh
  expect(panel.state.value?.conditions.mains).toBe(false)
  send(null, 12.6)
  await vi.waitFor(() => expect(panel.state.value?.conditions.mains).toBeNull())
  send(true, 13.7)
  await vi.waitFor(() => expect(panel.state.value?.conditions.mains).toBe(true))
})
