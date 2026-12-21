import type { RicochetStatus } from './types'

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

type Position = Pick<MapPoint, 'x' | 'y'>
type Plot = Map<number | null, Position>

// Each marker needs its own hit area and a line underneath for its caption.
// Start with the route geometry, using only the space the network occupies.
// The receiver (null) moves with the devices when the network is lopsided.
export function wirelessPlot(devices: MapDevice[], available: number) {
  const width = Math.max(72, Math.floor(available))
  const positions: Plot = new Map(wirelessMap(devices))
  positions.set(null, { x: 50, y: 50 })
  const xs = Array.from(positions.values(), p => p.x)
  const ys = Array.from(positions.values(), p => p.y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  const dx = Math.max(...xs) - left
  const dy = Math.max(...ys) - top
  function place(fraction: number, span: number, start: number, available: number) {
    return span < 0.001
      ? available / 2
      : (fraction - start) / span * available
  }

  for (const numbered of [false, true]) {
    if (!numbered && devices.length > CROWDED)
      continue
    const labelWidth = numbered
      ? 40
      : Math.min(120, Math.floor(width / 3) - 2)
    const separation = Math.max(labelWidth + 6, 52)
    const span = Math.max(0, Math.min(width - separation, 100 + dx * 7))
    const rise = dy < 0.001
      ? 0
      : Math.max(110, Math.min(410, dy * 4.5))
    const points: Plot = new Map()
    for (const [key, p] of positions) {
      const x = (width - span) / 2 + place(p.x, dx, left, span)
      const y = 32 + place(p.y, dy, top, rise)
      const fits = Array.from(points).every(([other, at]) => {
        const gap = key === null || other === null
          ? (separation + 60) / 2
          : separation
        return Math.abs(x - at.x) >= gap - 0.01 || Math.abs(y - at.y) >= 68
      })
      if (!fits)
        break
      points.set(key, { x, y })
    }
    if (points.size === positions.size) {
      return {
        width,
        height: rise + 76,
        points,
        labelWidth,
        numbered,
      }
    }
  }

  // A busy receiver can have 32 devices, including several behind a single
  // repeater. Snap each to its nearest free place, reserving the centre.
  const odd = (n: number) => n % 2
    ? n
    : n + 1
  const cols = Math.max(1, Math.min(odd(Math.floor(width / 50) - 1), odd(Math.ceil(Math.sqrt(positions.size * 1.6)))))
  const rows = odd(Math.ceil(positions.size / cols))
  const column = Math.min(width / cols, 132)
  const row = Math.max(70, Math.min(100, column))
  const height = rows * row + 8
  const numbered = column < 90 || devices.length > CROWDED
  const labelWidth = numbered
    ? 40
    : Math.min(120, Math.floor(column - 8))
  const points: Plot = new Map([
    [
      null,
      { x: width / 2, y: height / 2 - 4 },
    ],
  ])
  const slots = Array.from({ length: cols * rows }, (_, i) => ({
    x: width / 2 + (i % cols - (cols - 1) / 2) * column,
    y: (Math.floor(i / cols) + 0.5) * row,
  }))
  slots.splice(Math.floor(slots.length / 2), 1)
  for (const [zone, p] of positions) {
    if (zone === null)
      continue
    const distance = (slot: Position) => Math.hypot(
      (slot.x - width / 2) / (column * cols) - (p.x - 50) / 100,
      slot.y / (row * rows) - p.y / 100,
    )
    const closest = slots.reduce((best, slot, i) => distance(slot) < distance(slots[best]!)
      ? i
      : best, 0)
    points.set(zone, slots.splice(closest, 1)[0]!)
  }
  return {
    width,
    height,
    points,
    labelWidth,
    numbered,
  }
}

// Only the final hop ends at the receiver. Missing and out-of-range relays
// still appear in the text route but must not create a direct line here.
export function plottedHops(points: Plot, zone: number, radio: Pick<RicochetStatus, 'signal' | 'via'> | null) {
  const levels = radio?.signal ?? []
  return levels.flatMap((level, i) => {
    const start = i === 0
      ? zone
      : radio?.via?.[i - 1]
    const end = i === levels.length - 1
      ? null
      : radio?.via?.[i]
    if (start === undefined || end === undefined || start === end)
      return []
    const from = points.get(start)
    const to = points.get(end)
    if (!from || !to)
      return []
    return [
      {
        key: `${start}-${end}-${i}`,
        first: i === 0,
        from,
        to,
        level,
        x: (from.x + to.x) / 2,
        y: (from.y + to.y) / 2,
      },
    ]
  })
}
