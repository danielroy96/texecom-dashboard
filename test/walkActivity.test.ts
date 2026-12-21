import type { LiveEvent } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { effectScope, shallowRef } from 'vue'
import { useWalkActivity } from '~/composables/useWalkActivity'

describe('passive walk test', () => {
  it('keeps the first time and every activation in a burst, even before an unrelated event', () => {
    const latest = shallowRef<LiveEvent & { at: Date }>()
    let running = false
    const scope = effectScope()
    const ticks = scope.run(() => useWalkActivity(() => latest.value, zone => running && zone <= 2))!
    const activity = (zone: number, time: number, active = true) => {
      latest.value = {
        type: 'zone',
        zone,
        active,
        at: new Date(time),
      }
    }
    activity(1, 50)
    running = true
    activity(1, 100)
    activity(1, 200, false)
    activity(2, 300)
    activity(1, 400)
    activity(3, 500)
    latest.value = {
      type: 'area',
      area: 1,
      state: 'disarmed',
      at: new Date(600),
    }
    running = false
    activity(2, 700)
    expect(ticks.value).toEqual({
      1: {
        zone: 1,
        at: new Date(100).toISOString(),
        count: 2,
      },
      2: {
        zone: 2,
        at: new Date(300).toISOString(),
        count: 1,
      },
    })
    scope.stop()
  })
})
