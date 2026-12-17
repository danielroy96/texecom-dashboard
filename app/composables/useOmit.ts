import type { Item } from '~/utils/types'

// Omitting zones (gateway.control): which zones can be omitted (the Omittable zone attribute,
// from the settings), and omitting or reinstating one with a panel user's code. The service
// checks the code, sends Connect's Bypass Zone (or Unbypass Zone), and only says yes once the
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

  /** What went wrong, in words. */
  function explain(err: unknown): string {
    return explainError(err, {
      wrong_code: 'That code can\'t omit this zone (the user needs Omitting and the zone\'s area).',
      not_unset: 'Its area isn\'t disarmed.',
      not_confirmed: 'The panel took the request, but didn\'t show the zone changed. Check the keypad.',
    })
  }

  return { omittable, load, setOmitted, explain }
}
