import type { DeviceDiagnostics, Item } from '~/utils/types'

// Which settings are for hardware this panel hasn't got, so the sidebar can leave them out:
// wireless with no device learned, ARCs (and what's sent to them) with none set up, expanders
// when the panel's live status shows none fitted. Anything not known stays shown. "Show all"
// brings them back; a hidden page still opens from its link or search.

const hidden = ref<Set<string>>(new Set())
const showAll = ref(false)
let checked = false

export function useFitted() {
  const { api } = useApi()
  const { schema } = usePanel()

  if (import.meta.client && !checked)
    showAll.value = localStorage.getItem('texecom-dashboard-show-all') === '1'
  watch(showAll, v => localStorage.setItem('texecom-dashboard-show-all', v
    ? '1'
    : '0'))

  async function none(resource: string, inUse: (i: Item) => boolean) {
    if (!schema.value?.resources.some(r => r.key === resource))
      return false
    try {
      const { items } = await api<{ items: Item[] }>(`config/${resource}`)
      return !items.some(inUse)
    }
    catch {
      return false
    }
  }

  /** Check once per sign-in, after the schema has loaded. */
  async function check(force = false) {
    if ((checked && !force) || !schema.value)
      return
    checked = true
    const out = new Set<string>()
    const [noWireless, noArcs, devices] = await Promise.all([
      none('wireless', i => !!i.values.device_id),
      none('arcs', i => i.values.protocol !== 0),
      api<DeviceDiagnostics>('diagnostics/devices').catch(() => null),
    ])
    if (noWireless)
      out.add('wireless')
    if (noArcs)
      ['arcs', 'zone_reports', 'event_reports'].forEach(k => out.add(k))
    if (devices?.status_mapped && devices.expanders.length && devices.expanders.every(e => e.status && !e.status.fitted && !e.status.present))
      out.add('expanders')
    hidden.value = out
  }

  function reset() {
    checked = false
    hidden.value = new Set()
  }

  const isHidden = (key: string) => !showAll.value && hidden.value.has(key)

  return {
    hidden,
    showAll,
    check,
    reset,
    isHidden,
  }
}
