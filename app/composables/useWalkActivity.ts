import type { LiveEvent } from '~/utils/types'
import { ref, watch } from 'vue'

export interface WalkTick {
  zone: number
  at: string
  count: number
}

export function useWalkActivity(latest: () => (LiveEvent & { at: Date }) | undefined, listening: (zone: number) => boolean) {
  const ticks = ref<Record<number, WalkTick>>({})
  // One stream read can deliver several events before Vue renders. Record each
  // arrival, even when a different event immediately replaces it at the top.
  watch(latest, (ev) => {
    if (ev?.type !== 'zone' || !ev.active || !listening(ev.zone))
      return
    const first = ticks.value[ev.zone]
    ticks.value[ev.zone] = first
      ? { ...first, count: first.count + 1 }
      : {
          zone: ev.zone,
          at: ev.at.toISOString(),
          count: 1,
        }
  }, { flush: 'sync' })
  return ticks
}
