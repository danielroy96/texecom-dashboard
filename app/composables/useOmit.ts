// Omitting zones (gateway.control): which zones can be omitted (the Omittable zone attribute,
// from the settings), and omitting or reinstating one with a panel user's code. The service
// checks the code, sends Connect's Bypass Zone (or Unbypass Zone), and only says yes once the
// panel reports the zone omitted.

export function useOmit() {
  const { api } = useApi()
  const { info } = usePanel()
  // Both cards follow the same settings read, including changes made while the app is open.
  const { items, error, isLoading, stale, checking, readAgain } = useConfigItems(() => info.value?.controls?.control ? 'zones' : undefined)
  const available = computed(() => !isLoading.value && !error.value && !stale.value && !checking.value)
  const omittable = computed(() => new Set((available.value
    ? items.value
    : [])
    .filter(i => Array.isArray(i.values.attributes_1) && i.values.attributes_1.includes(1))
    .map(i => i.number)))

  function setOmitted(zone: number, omit: boolean, code: string) {
    return api<{ user: string }>(`zones/${zone}/${omit ? 'omit' : 'reinstate'}`, {
      method: 'POST',
      body: { code },
    })
  }

  /** What went wrong, in words. */
  function explain(err: unknown): string {
    return explainError(err, {
      wrong_code: 'The user needs Omitting permission and access to all areas of this zone.',
      not_unset: 'Its area isn\'t disarmed.',
      not_confirmed: 'The panel took the request, but didn\'t show the zone changed. Check the keypad.',
    })
  }

  return {
    omittable,
    error,
    isLoading,
    stale,
    checking,
    readAgain,
    setOmitted,
    explain,
  }
}
