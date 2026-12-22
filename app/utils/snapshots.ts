import type { Snapshot } from './types'
import { formatTime } from './format'

const reasons: Record<string, string> = {
  'service started': 'Service started',
  'daily': 'Daily check',
  'site data changed': 'Site data changed',
  'engineer left programming': 'Engineer left programming',
  'taken by hand': 'Manual snapshot',
  'restored': 'Backup restored',
  'restore stopped partway': 'Restore interrupted',
}

export function snapshotOption(s: Snapshot) {
  return {
    value: s.id,
    label: formatTime(s.taken, { seconds: true }),
    description: `#${s.id} · ${reasons[s.reason] ?? s.reason}`,
  }
}
