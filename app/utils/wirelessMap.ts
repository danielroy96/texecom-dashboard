// Where each wireless device goes on the signal map: the receiver in the middle, the devices it
// hears directly around it, and any whose messages are relayed further out, beside their repeater.

/** More devices than this need the room their names would take. */
export const CROWDED = 14

export interface MapDevice {
  zone: number
  /** The first device that relays its messages, or null if they go straight to the receiver. */
  via: number | null
}

export interface MapPoint {
  /** Percent of the map's width and height. */
  x: number
  y: number
  /** Hops to the receiver, as drawn. */
  depth: number
}

export function wirelessMap(devices: MapDevice[]): Map<number, MapPoint> {
  const byZone = new Map(devices.map(d => [d.zone, d]))
  // Each route is as of that device's last message, so two can name each other: draw the one
  // that closes the loop as if it went straight to the receiver.
  const parents = new Map<number, number | null>()
  for (const device of devices) {
    let parent = device.via !== null && byZone.has(device.via)
      ? device.via
      : null
    for (let up = parent; up !== null; up = parents.get(up) ?? null) {
      if (up === device.zone) {
        parent = null
        break
      }
    }
    parents.set(device.zone, parent)
  }
  const children = (zone: number | null) => devices.filter(d => parents.get(d.zone) === zone).map(d => d.zone)
  const leaves = (zone: number): number => children(zone).reduce((sum, child) => sum + leaves(child), 0) || 1
  const depth = (zone: number): number => {
    const parent = parents.get(zone) ?? null
    return parent === null
      ? 1
      : depth(parent) + 1
  }

  const deepest = Math.max(1, ...devices.map(d => depth(d.zone)))
  /** How far out a ring is, as a share of the way to the edge. */
  const ring = (level: number) => deepest === 1
    ? 0.8
    : 0.42 + 0.46 * (level - 1) / (deepest - 1)
  const points = new Map<number, MapPoint>()
  // Each device gets a slice of the circle as wide as the devices beyond it need.
  function place(zones: number[], from: number, to: number, level: number) {
    const total = zones.reduce((sum, zone) => sum + leaves(zone), 0)
    let start = from
    for (const [i, zone] of zones.entries()) {
      const end = start + (to - from) * leaves(zone) / total
      const angle = (start + end) / 2 * 2 * Math.PI
      // When the first ring is busy, every other device with nothing beyond it moves off it to
      // make room. Not further out, where it would look like part of another device's route.
      const share = ring(level)
      const step = level === 1 && i % 2 && devices.length > CROWDED && !children(zone).length
        ? (deepest === 1
            ? -0.27
            : 0.27)
        : 0
      const radius = 50 * (share + step)
      points.set(zone, {
        x: 50 + radius * Math.sin(angle),
        y: 50 - radius * Math.cos(angle),
        depth: level,
      })
      place(children(zone), start, end, level + 1)
      start = end
    }
  }
  place(children(null), 0, 1, 1)
  return points
}
