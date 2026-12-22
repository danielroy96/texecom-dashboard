export interface ChartTick {
  /** Fraction of the plotting width, from the left edge. */
  x: number
  label: string
}

/**
 * Fit chronological labels to the available space, keeping the ends when possible.
 * Only the text moves. Grid lines and data stay at their actual times.
 */
export function chartLabels<T extends ChartTick>(ticks: T[], width: number) {
  const gap = 8
  const labels = ticks.flatMap((tick) => {
    // Tabular 12px type, with a little room for month names.
    const size = tick.label.length * 8 - (tick.label.match(/:/g)?.length ?? 0) * 4
    if (!tick.label || size > width || !(tick.x >= 0 && tick.x <= 1))
      return []
    const anchor = tick.x * width
    const left = Math.min(width - size, Math.max(0, anchor - size / 2))
    return [
      {
        ...tick,
        shift: (anchor - left) / size,
        left,
        right: left + size,
      },
    ]
  })
  const first = labels[0]
  const last = labels.at(-1)
  if (!first || !last || first === last)
    return labels
  const shown = [first]
  if (last.left < first.right + gap)
    return shown
  for (const tick of labels.slice(1, -1)) {
    if (tick.left >= shown.at(-1)!.right + gap && tick.right + gap <= last.left)
      shown.push(tick)
  }
  shown.push(last)
  return shown
}
