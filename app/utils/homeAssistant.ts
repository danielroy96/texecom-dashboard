// What Home Assistant's WebSocket API answers about the panel's entities, and how to find them.

export interface RegistryEntry {
  entity_id: string
  platform: string
  unique_id: string
  disabled_by: string | null
}

/** One state from history_during_period's short form: the state and when (seconds). */
export interface HistoryState {
  s: string
  lu: number
}

/** One bucket from statistics_during_period (times in ms). */
export interface Statistic {
  start: number
  end: number
  mean?: number | null
  min?: number | null
  max?: number | null
}

/** The alarm service's entities by its own unique ID, less the "texecom_". Renaming one in Home Assistant doesn't change that. */
export function alarmEntities(entries: RegistryEntry[]): Record<string, string> {
  return Object.fromEntries(entries
    .filter(e => e.platform === 'mqtt' && !e.disabled_by && String(e.unique_id).startsWith('texecom_'))
    .map(e => [
      e.unique_id.slice('texecom_'.length),
      e.entity_id,
    ]))
}

/** The entity a zone's open and closed go to. */
export const zoneEntity = (zone: number) => `zone_${String(zone).padStart(3, '0')}`
