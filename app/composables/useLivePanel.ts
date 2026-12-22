// A connection to the dashboard alone cannot guarantee fresh panel data.
export function useLivePanel() {
  const { streaming, updatedAt, loadError, info, state } = usePanel()
  const now = useNow()
  return computed(() => !!(streaming.value && info.value?.link && state.value?.link
    && !loadError.value && updatedAt.value && now.value - updatedAt.value < 75000))
}

/** For controls the service only allows when all areas are disarmed. */
export function useDisarmNotice() {
  const { state } = usePanel()
  return computed(() => {
    const areas = areasToDisarm(state.value)
    if (!areas.length)
      return ''
    return `${areaList(areas)} ${areas.length === 1
      ? 'is'
      : 'are'} not disarmed.`
  })
}
