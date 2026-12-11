import { describe, expect, it } from 'vitest'
import { NO_AREAS, pulseShare, record, SOUND, SoundPanel, toneHz, volumeWidth } from '~/utils/sounds'

// The expected timings are the firmware's (its speaker steps every 4 ms) (texecom-service docs/memory-map.md, Firmware).

function panel(areas: Partial<typeof NO_AREAS> = {}, options = 0x7F) {
  const p = new SoundPanel()
  p.areas = {
    ...NO_AREAS,
    ...areas,
  }
  p.keypad = { areas: 0x01, options, volume: 4 }
  return p
}

/** When each run of step value `n` starts. */
function starts(steps: { at: number, n: number }[], n: number) {
  return steps.filter(s => s.n === n).map(s => s.at)
}

describe('toneHz', () => {
  it('is 24 MHz over 255 × (n + 1)', () => {
    expect(toneHz(0x94)).toBeCloseTo(631.7, 1)
    expect(toneHz(0x5A)).toBeCloseTo(1034.3, 1)
    expect(toneHz(0xFF)).toBeCloseTo(367.6, 1)
    expect(toneHz(0x18)).toBeCloseTo(3764.7, 1)
    expect(toneHz(0)).toBe(0)
  })
})

describe('volumeWidth', () => {
  it('follows the firmware table, clamped to 1-8', () => {
    expect(volumeWidth(1)).toBe(1)
    expect(volumeWidth(4)).toBe(6)
    expect(volumeWidth(8)).toBe(130)
    expect(volumeWidth(12)).toBe(130)
    expect(volumeWidth(0)).toBe(1)
  })
})

describe('soundPanel', () => {
  it('is silent with nothing going on', () => {
    expect(record(panel(), 1000)).toEqual([
      { at: 0, n: 0 },
    ])
  })

  it('plays the exit tone steadily while exiting and ready', () => {
    expect(record(panel({ exit: 1, ready: 1 }), 1000)).toEqual([
      { at: 0, n: 0x94 },
    ])
  })

  it('raises the exit tone in its last seconds', () => {
    expect(record(panel({ exit: 1, ready: 1, exitEnding: 1 }), 300)).toEqual([
      { at: 0, n: 0x4B },
    ])
  })

  it('warbles (the fault tone) while exiting with the area not ready', () => {
    expect(record(panel({ exit: 1, ready: 0 }), 1600)).toEqual([
      { at: 0, n: 0xC0 },
      { at: 516, n: 0x60 },
      { at: 1032, n: 0xC0 },
      { at: 1548, n: 0x60 },
    ])
  })

  it('pulses the entry tone, 500 ms in every 1004', () => {
    expect(record(panel({ entry: 1 }), 2400)).toEqual([
      { at: 0, n: 0x94 },
      { at: 500, n: 0 },
      { at: 1004, n: 0x94 },
      { at: 1504, n: 0 },
      { at: 2008, n: 0x94 },
    ])
  })

  it('clicks for part set entry', () => {
    expect(record(panel({ entry: 1, entryQuiet: 1 }), 1200)).toEqual([
      { at: 0, n: 0x94 },
      { at: 12, n: 0 },
      { at: 1004, n: 0x94 },
      { at: 1016, n: 0 },
    ])
  })

  it('sweeps the alarm between 0x18 and 0x48 every 136 ms', () => {
    const steps = record(panel({ alarm: 1 }), 4000).filter(s => s.at >= 200)
    const tops = starts(steps, 0x18)
    expect(tops.length).toBeGreaterThan(20)
    expect(tops[1]! - tops[0]!).toBe(136)
    expect(Math.min(...steps.map(s => s.n))).toBe(0x18)
    expect(Math.max(...steps.map(s => s.n))).toBe(0x48)
  })

  it('sweeps fire between 0x5A and 0xFF every 896 ms, over the alarm', () => {
    const steps = record(panel({ fire: 1, alarm: 1 }), 5000).filter(s => s.at >= 500)
    const tops = starts(steps, 0x5A)
    expect(tops[1]! - tops[0]!).toBe(896)
    expect(Math.max(...steps.map(s => s.n))).toBe(0xFF)
  })

  it('plays accept and error once', () => {
    const a = panel()
    a.oneShot(SOUND.accept)
    expect(record(a, 1000)).toEqual([
      { at: 0, n: 0x3C },
      { at: 80, n: 0x2D },
      { at: 160, n: 0x22 },
      { at: 240, n: 0 },
    ])
    const e = panel()
    e.oneShot(SOUND.error)
    expect(record(e, 1000)).toEqual([
      { at: 0, n: 0xFF },
      { at: 240, n: 0 },
    ])
  })

  it('chimes in bursts of three ding-dongs, one burst for each chime number', () => {
    for (const [type, bursts] of [
      [
        1,
        [100],
      ],
      [
        2,
        [100, 1900],
      ],
      [
        3,
        [100, 1900, 3700],
      ],
    ] as const) {
      const p = panel({ chimeOn: 1 })
      p.zoneOpened(0x01, type)
      const steps = record(p, 6000)
      expect(starts(steps, 0x48)).toEqual(bursts.flatMap(b => [b, b + 300, b + 600]))
      expect(starts(steps, 0x5E)).toEqual(bursts.flatMap(b => [b + 75, b + 375, b + 675]))
    }
  })

  it('doesn\'t chime when chime is off, the zone\'s chime is off or the zone is in another area', () => {
    const off = panel({ chimeOn: 0 })
    off.zoneOpened(0x01, 1)
    expect(record(off, 2000)).toEqual([
      { at: 0, n: 0 },
    ])
    const zoneOff = panel({ chimeOn: 1 })
    zoneOff.zoneOpened(0x01, 0)
    expect(record(zoneOff, 2000)).toEqual([
      { at: 0, n: 0 },
    ])
    const elsewhere = panel({ chimeOn: 0x02 })
    elsewhere.zoneOpened(0x02, 1)
    expect(record(elsewhere, 2000)).toEqual([
      { at: 0, n: 0 },
    ])
  })

  it('follows the keypad\'s sounder options and areas', () => {
    expect(record(panel({ exit: 1, ready: 1 }, 0x7F & ~0x20), 500)).toEqual([
      { at: 0, n: 0 },
    ])
    expect(record(panel({ entry: 1 }, 0x7F & ~0x10), 500)).toEqual([
      { at: 0, n: 0 },
    ])
    expect(record(panel({ alarm: 1 }, 0x7F & ~0x02), 500)).toEqual([
      { at: 0, n: 0 },
    ])
    expect(record(panel({ exit: 0x02, ready: 0x02 }), 500)).toEqual([
      { at: 0, n: 0 },
    ])
  })

  it('stops the exit tone when it\'s silenced', () => {
    const p = panel({ exit: 1, ready: 0 })
    p.exitSilenced = 1
    expect(record(p, 500)).toEqual([
      { at: 0, n: 0 },
    ])
  })

  it('stops when the area stops exiting', () => {
    const p = panel({ exit: 1, ready: 1 })
    record(p, 250)
    p.areas = { ...NO_AREAS }
    expect(record(p, 300)).toEqual([
      { at: 0, n: 0x94 },
      { at: 50, n: 0 },
    ])
  })
})

describe('pulseShare', () => {
  it('is the share of the sample the pulse is high', () => {
    expect(pulseShare(0, 1, 0.5)).toBeCloseTo(0.5)
    expect(pulseShare(0, 0.25, 0.5)).toBeCloseTo(1)
    expect(pulseShare(0.5, 0.25, 0.5)).toBeCloseTo(0)
    expect(pulseShare(0.4, 0.2, 0.5)).toBeCloseTo(0.5)
  })
  it('keeps a pulse narrower than a sample', () => {
    // A 0.02 wide pulse inside a 0.1 step: high for a fifth of it.
    expect(pulseShare(0.95, 0.1, 0.02)).toBeCloseTo(0.2)
  })
})
