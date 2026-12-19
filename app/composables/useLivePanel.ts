// A connection to the dashboard alone cannot guarantee fresh panel data.
export function useLivePanel() {
  const { streaming, updatedAt, loadError, info, state } = usePanel()
  const now = useNow()
  return computed(() => !!(streaming.value && info.value?.link && state.value?.link
    && !loadError.value && updatedAt.value && now.value - updatedAt.value < 75000))
}
