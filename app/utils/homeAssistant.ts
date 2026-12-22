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

// Use the service's discovery IDs. A user can rename a sensor in Home Assistant
// or disable just one of the pair. Never infer a sensor from its display name.
const MEASUREMENTS = [
  {
    value: 'voltage',
    label: 'Voltage',
    unit: 'V',
    digits: 2,
    channels: [
      { key: 'panel_voltage', label: 'Panel supply', tone: 1 },
      { key: 'battery_voltage', label: 'Battery', tone: 2 },
    ],
  },
  {
    value: 'current',
    label: 'Current',
    unit: 'mA',
    digits: 0,
    channels: [
      { key: 'panel_current_ma', label: 'Panel current', tone: 1 },
      { key: 'battery_current_ma', label: 'Battery charging', tone: 2 },
    ],
  },
] as const
export type PowerMeasurement = typeof MEASUREMENTS[number]['value']

export function powerMeasurements(entities: Record<string, string> = {}) {
  return MEASUREMENTS.map(({ channels, ...measurement }) => ({
    ...measurement,
    channels: channels.flatMap((channel) => {
      const id = entities[channel.key]
      return id
        ? [
            { ...channel, id },
          ]
        : []
    }),
  })).filter(m => m.channels.length)
}
