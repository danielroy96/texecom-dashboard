import type { Resource } from '~/utils/types'

// Extra context for a settings list, from the same reads as Diagnostics.
// An unavailable reading must not hide a slot or block its editor.
export function useSettingReadings(resource: Ref<Resource | undefined>) {
  const deviceKind = computed(() => {
    const key = resource.value?.key
    return key === 'keypads' || key === 'expanders'
      ? key
      : undefined
  })
  const timers = computed(() => resource.value?.key === 'control_timers')
  const network = useDiagnosticQuery('devices', {
    enabled: () => !!deviceKind.value,
  })
  const outputs = useDiagnosticQuery('outputs', {
    enabled: () => timers.value,
  })
  const online = useLivePanel()

  function device(number: number) {
    return deviceKind.value
      ? deviceReading(deviceKind.value, number, network.data.value, !!network.error.value || !online.value)
      : undefined
  }

  function assignment(number: number) {
    if (!timers.value)
      return undefined
    if (outputs.isPending.value)
      return 'Reading assignments…'
    const data = outputs.data.value
    const timer = data?.control_timers?.find(t => t.number === number)
    if (!data || !timer || outputs.error.value || !online.value)
      return 'Assignments unavailable'
    const partial = !!(data.timers_error || data.config_error)
    const label = timerActions(timer, n => data.outputs.find(o => o.number === n)?.name ?? `Output ${n}`, partial)
    return partial && label !== 'Assignments unavailable'
      ? `${label} · Partial list`
      : label
  }

  function refreshReadings() {
    if (deviceKind.value)
      void network.refetch()
    if (timers.value)
      void outputs.refetch()
  }

  return {
    deviceKind,
    device,
    timers,
    assignment,
    refreshReadings,
  }
}
