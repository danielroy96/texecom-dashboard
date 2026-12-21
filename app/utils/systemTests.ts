import type { SystemTest, Tests } from './types'

// Area names and any staged rename are looked up by panel number. Only
// convert to a keypad letter when displaying the name.
export function soakTestAreas(areas: Tests['soak']['areas']) {
  return Object.entries(areas ?? {})
    .filter(([, status]) => status.on_test || status.test_fail)
    .map(([number, status]) => ({
      number: Number(number),
      failed: status.test_fail,
    }))
}

const presets = [
  5,
  15,
  30,
  60,
  120,
  300,
  600,
  900,
  1200,
  1800,
]

export function testDurations(test: Pick<SystemTest, 'default_seconds' | 'max_seconds'>) {
  // The panel outputs test defaults to 10 seconds, between the usual presets.
  const values = new Set([...presets, test.default_seconds, test.max_seconds])
  return [...values].filter(s => s > 0 && s <= test.max_seconds).sort((a, b) => a - b).map(value => ({
    value,
    label: value % 60 === 0
      ? `${value / 60} minute${value === 60
        ? ''
        : 's'}`
      : `${value} second${value === 1
        ? ''
        : 's'}`,
  }))
}
