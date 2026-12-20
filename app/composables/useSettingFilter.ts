// Global search opens a specific field. Clearing the filter must also clear the link,
// otherwise reloading (or choosing the same result again) brings back a stale selection.
export function useSettingFilter() {
  const route = useRoute()
  const router = useRouter()
  const filter = ref('')

  watch([
    () => route.path,
    () => route.query.find,
  ], () => {
    filter.value = String(route.query.find ?? '')
  }, { immediate: true })

  watch(filter, (value) => {
    if (!value && route.query.find) {
      void router.replace({
        query: { ...route.query, find: undefined, field: undefined },
      })
    }
  })
  return filter
}
