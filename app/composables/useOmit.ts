import type { Item } from '~/utils/types'
import { ApiError } from '~/composables/useApi'

// Omitting zones (gateway.control): which zones can be omitted (the Omittable zone attribute,
// from the settings), and omitting or reinstating one with a panel user's code. The service
// types the code on the panel's virtual keypad, after checking it, and only says yes once the
// panel reports the zone omitted.

const omittable = shallowRef<Set<number> | null>(null)
let loading: Promise<void> | null = null

export function useOmit() {
  const { api } = useApi()

  function load() {
    loading ??= api<{ items: Item[] }>('config/zones')
      .then((res) => {
        omittable.value = new Set(res.items
          .filter(i => Array.isArray(i.values.attributes_1) && (i.values.attributes_1 as number[]).includes(1))
          .map(i => i.number))
      })
      .catch(() => {
        loading = null // the panel may be busy: try again next time
      })
    return loading
  }

  function setOmitted(zone: number, omit: boolean, code: string) {
    return api<{ user: string }>(`zones/${zone}/${omit ? 'omit' : 'reinstate'}`, {
      method: 'POST',
      body: { code },
    })
  }

  /** What went wrong, in words, and how long to wait when locked out. */
  function explain(err: unknown): { message: string, retryAfter?: number } {
    const e = err instanceof ApiError
      ? err
      : null
    switch (e?.data.code) {
      case 'wrong_code': return { message: 'That code can\'t omit this zone (the user needs Omitting and the zone\'s area).' }
      case 'locked_out': return {
        message: 'Too many wrong codes. Wait, then try again, or use a keypad.',
        retryAfter: Number(e.data.retry_after ?? 90),
      }
      case 'not_omittable': return { message: 'This zone can\'t be omitted: it hasn\'t the Omittable attribute.' }
      case 'not_unset': return { message: 'Its area isn\'t unset.' }
      case 'already_omitted': return { message: 'It\'s already omitted.' }
      case 'not_omitted': return { message: 'It isn\'t omitted.' }
      case 'not_confirmed': return { message: 'The keys went to the panel, but it didn\'t show the zone changed. Check the keypad.' }
      case 'udl_busy': return { message: 'The panel isn\'t letting us read its settings just now (someone used a keypad). Try again in a minute.' }
    }
    return { message: (err as Error).message }
  }

  return { omittable, load, setOmitted, explain }
}
