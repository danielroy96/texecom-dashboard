import { describe, expect, it } from 'vitest'
import { chartLabels } from '~/utils/chartLabels'

const day = [
  '00:00',
  '06:00',
  '12:00',
  '18:00',
  '24:00',
].map((label, i) => ({ label, x: i / 4 }))

describe('time labels in a changing chart width', () => {
  it('keeps the ends and skips labels that would collide', () => {
    expect(chartLabels(day, 0)).toEqual([])
    expect(chartLabels(day, 52).map(t => t.label)).toEqual(['00:00'])
    expect(chartLabels(day, 184).map(t => t.label)).toEqual(['00:00', '12:00', '24:00'])
    expect(chartLabels(day, 256).map(t => t.label)).toEqual(day.map(t => t.label))
    expect(chartLabels(day, 420).map(t => t.label)).toEqual(day.map(t => t.label))
  })

  it('shifts the label within the plot, without shifting the time it represents', () => {
    const ticks = [0.03, 0.18, 0.34, 0.71, 0.98].map((x, i) => ({
      x,
      label: i === 4
        ? '17:45:09'
        : '2:12',
    }))
    for (const width of [90, 220, 390, 680]) {
      const labels = chartLabels(ticks, width)
      for (const [i, label] of labels.entries()) {
        expect(ticks.some(t => t.x === label.x)).toBe(true)
        expect(label.left).toBeGreaterThanOrEqual(i
          ? labels[i - 1]!.right + 8
          : 0)
        expect(label.right).toBeLessThanOrEqual(width)
      }
    }
  })

  it('ignores marks outside the plot and handles a single mark', () => {
    expect(chartLabels([-1, 0.5, 1.2].map(x => ({ x, label: 'Jan' })), 100)).toMatchObject([
      { x: 0.5, shift: 0.5 },
    ])
  })
})
