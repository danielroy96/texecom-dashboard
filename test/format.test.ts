import type { Field, Resource, StateSnapshot } from '~/utils/types'
import { describe, expect, it } from 'vitest'
import { areasInUse, areasToDisarm, areaSummary, bitsOn, commonTimes, csvCell, eventText, fieldLabel, formatDrift, formatTime, helpParts, inactiveBecause, jammingEvent, logResultCount, matches, matchingZones, namesFirst, NAV_GROUPS, notFittedNote, sameValue, sections, settingDescription, settingPlace, systemAlerts, TOPICS, VIEWS, zoneLiveBadge, zoneSettings } from '~/utils/format'

describe('keypad event text', () => {
  it('distinguishes alarms from restorals and avoids repeating group words', () => {
    expect(eventText({ name: 'Keypad Tamper', group_word: 'Restore' })).toBe('Keypad Tamper · Restore')
    expect(eventText({ name: 'Keypad Tamper', group_word: 'Tamper' })).toBe('Keypad Tamper')
    expect(eventText({ name: 'RF Device Low Battery', group_word: 'Alarm' })).toBe('RF Device Low Battery · Alarm')
    expect(eventText({ name: 'Expander Low Voltage' })).toBe('Expander Low Voltage')
  })

  it('retains the last jamming event’s group beside its timestamp', () => {
    const panel_time = '2026-10-23T10:11:00Z'
    expect(jammingEvent({ panel_time, group_word: 'Restore' })).toBe(`Restore · ${formatTime(panel_time)}`)
    expect(jammingEvent({ panel_time })).toBe(formatTime(panel_time))
    expect(jammingEvent()).toBe('None in the event log')
  })
})

describe('live zone badges', () => {
  const door = {
    name: 'Hall',
    areas: 1,
    type: 1,
    type_name: 'Entry/Exit 1',
    active: null,
  }

  it('waits for a reading before calling a detector clear or a door closed', () => {
    expect(zoneLiveBadge(door)).toEqual({ label: 'Unknown', color: 'neutral' })
    expect(zoneLiveBadge({ ...door, type_name: 'Interior' }).label).toBe('Unknown')
    expect(zoneLiveBadge({ ...door, active: false }).label).toBe('Closed')
    expect(zoneLiveBadge({ ...door, condition: 'secure' }).label).toBe('Closed')
    expect(zoneLiveBadge({ ...door, condition: 'active' }).label).toBe('Open')
  })

  it('keeps known faults, tampers and omissions visible without an activity reading', () => {
    expect(zoneLiveBadge({ ...door, fault: true }).label).toBe('Fault')
    expect(zoneLiveBadge({ ...door, condition: 'tamper' }).label).toBe('Tamper')
    expect(zoneLiveBadge({ ...door, bypassed: true }).label).toBe('Omitted')
  })
})

describe('zone shortcuts', () => {
  const zones = [
    { name: 'Rear garage', number: 90 },
    { name: 'Garage', number: 9 },
    { name: 'Garage', number: 11 },
  ]

  it('opens the exact zone, including when zone names repeat', () => {
    for (const q of [
      'zone 9',
      'Zone 009',
      'Zone #9',
      'Z9',
      '#9',
    ])
      expect(matchingZones(q, zones).map(z => z.number)).toEqual([9])
    expect(zoneSettings(9)).toEqual({
      path: '/settings/zones',
      query: { item: '9' },
    })
  })

  it('ranks whole names first and leaves generic searches to the command palette', () => {
    expect(matchingZones('  GARAGE ', zones).map(z => z.number)).toEqual([9, 11, 90])
    for (const q of [
      '',
      'a',
      'Zones',
      'Zone type',
      'Area timers 9',
      '9',
    ])
      expect(matchingZones(q, zones)).toEqual([])
  })
})

describe('panel clock drift', () => {
  it('carries rounded minutes into the next hour in both directions', () => {
    expect(formatDrift(7169)).toBe('1 h 59 min fast')
    expect(formatDrift(7170)).toBe('2 h fast')
    expect(formatDrift(-7199)).toBe('2 h slow')
    expect(formatDrift(-7230)).toBe('2 h 1 min slow')
  })

  it('keeps seconds for short differences', () => {
    expect(formatDrift(-1)).toBe('on time')
    expect(formatDrift(10)).toBe('10 s fast')
    expect(formatDrift(-3599)).toBe('59 min 59 s slow')
  })
})

describe('logResultCount', () => {
  const archive = { loaded: 200, total: 480, more: true }

  it('distinguishes the loaded page from all events in the selected dates', () => {
    expect(logResultCount(archive)).toBe('200 of 480 events loaded')
    expect(logResultCount({ ...archive, total: null })).toBe('200 events loaded')
    expect(logResultCount({ loaded: 1, total: null, more: false })).toBe('1 event')
  })

  it('qualifies matches until the whole date range has been searched', () => {
    expect(logResultCount({ ...archive, matches: 0 })).toBe('0 matches in 200 loaded events')
    expect(logResultCount({ ...archive, matches: 1 })).toBe('1 match in 200 loaded events')
    expect(logResultCount({
      loaded: 480,
      total: 480,
      more: false,
      matches: 3,
    })).toBe('3 matches')
  })
})

describe('csvCell', () => {
  it('quotes, and doubles quotes', () => {
    expect(csvCell('Front "main" door')).toBe('"Front ""main"" door"')
    expect(csvCell(null)).toBe('""')
  })
  it('keeps text that would be a formula as text', () => {
    for (const s of [
      '=HYPERLINK("x")',
      '+1',
      '-1+2',
      '@SUM(A1)',
      '\tx',
    ])
      expect(csvCell(s).startsWith('"\'')).toBe(true)
  })
  it('leaves numbers alone', () => {
    expect(csvCell(-5)).toBe('"-5"')
  })
})

describe('bitsOn', () => {
  it('numbers the bits from 1', () => {
    expect(bitsOn(0b1010_0001, 8)).toEqual([1, 6, 8])
    expect(bitsOn(0)).toEqual([])
  })
})

describe('arm suite slots', () => {
  it('keeps assignments visible and reserves named suites during setup', () => {
    const inUse = VIEWS.suites!.inUse!
    expect(inUse({
      name: '',
      areas: [2],
    })).toBe(true)
    expect(inUse({ name: 'Evening', areas: [] })).toBe(true)
    expect(inUse({ name: '', areas: [], arming_mode: 2 })).toBe(false)
  })
})

describe('areasInUse', () => {
  it('leaves out areas with no zones', () => {
    const state = {
      areas: {
        1: { state: 'disarmed' },
        2: { state: 'disarmed' },
        3: { state: 'armed_away' },
      },
      zones: {
        9: { areas: 0b001 },
        10: { areas: 0b100 },
      },
    } as unknown as StateSnapshot
    expect(areasInUse(state).map(a => a.n)).toEqual([1, 3])
    expect(areasInUse(null)).toEqual([])
  })
})

describe('area status summary', () => {
  function snapshot(states: (string | null)[], mask = 2 ** states.length - 1) {
    return {
      areas: Object.fromEntries(states.map((state, i) => [
        i + 1,
        { state },
      ])),
      zones: {
        9: { areas: mask },
      },
    } as unknown as StateSnapshot
  }

  it('includes every known active area when explaining why changes must wait', () => {
    expect(areasToDisarm(snapshot([
      'disarmed',
      'arming',
      'armed_away',
      'pending',
      'triggered',
      'armed_home',
    ], 1)))
      .toEqual([2, 3, 4, 5, 6])
    expect(areasToDisarm(snapshot(['disarmed', null]))).toEqual([])
  })

  it('shows missing and unrecognised readings ahead of a disarmed area', () => {
    const state = snapshot(['disarmed', null, 'unrecognised'], 15)
    expect(areaSummary(state)?.label).toBe('Unknown · 3 areas')
    expect(areaSummary(state)?.groups[0]?.numbers).toEqual([2, 3, 4])
    expect(areaSummary(snapshot(['disarmed', 'disarmed']))?.label).toBe('Disarmed')
    expect(areaSummary(snapshot(['armed_away'], 0))).toBeNull()
  })

  it('keeps urgent states visible and lists every active area through 32', () => {
    expect(areaSummary(snapshot(['armed_away', 'arming']))?.label).toBe('Exit delay · B')
    const states = Array.from({ length: 32 }).fill('armed_away')
    states[3] = 'pending'
    const summary = areaSummary(snapshot(states))
    expect(summary?.label).toBe('Entry delay · D')
    expect(summary?.groups[1]?.numbers).toContain(32)
    expect(summary?.groups[1]?.numbers).toHaveLength(31)
    states[30] = 'triggered'
    states[31] = 'triggered'
    expect(areaSummary(snapshot(states))?.label).toBe('Alarm · 31, 32')
  })
})

describe('sameValue', () => {
  it('compares lists in any order, as numbers', () => {
    expect(sameValue([10, 2, 1], [1, 2, 10])).toBe(true)
    expect(sameValue([1, 2], [1, 2, 3])).toBe(false)
    expect(sameValue([1, 3], [1, 2])).toBe(false)
  })
  it('compares other values exactly', () => {
    expect(sameValue('a', 'a')).toBe(true)
    expect(sameValue(1, '1' as unknown as number)).toBe(false)
    expect(sameValue(undefined, 0)).toBe(false)
  })
})

describe('systemAlerts', () => {
  const flag = (n: number, name: string, kind: 'fault' | 'attention' | 'status') => ({ flag: n, name, kind })

  it('shows faults and what needs someone, not statuses', () => {
    const got = systemAlerts([
      flag(8, 'Service Required', 'attention'),
      flag(13, 'System Open', 'status'),
      flag(9, 'Bell Fuse Blown', 'fault'),
    ], { faults: [], tampers: [] })
    expect(got.map(a => a.title)).toEqual(['Service due', 'Bell fuse blown'])
  })

  it('leaves out what a condition already shows', () => {
    const got = systemAlerts([
      flag(1, 'Mains Power Off', 'fault'),
      flag(5, 'Panel Lid Tamper', 'fault'),
    ], {
      faults: ['AC Fail'],
      tampers: [],
    })
    expect(got.map(a => a.flag)).toEqual([5])
  })

  it('names a flag without help by the manual\'s name', () => {
    expect(systemAlerts([
      flag(40, 'Com 3 Fault', 'fault'),
    ], null)[0]!.title).toBe('Com 3 Fault')
    expect(systemAlerts(null, null)).toEqual([])
  })
})

// Every section of the panel-wide lists is on a topic page (the service's schema, 2026-12-16).
// A new section there needs a topic here, or it's only found under Panel's full lists.
describe('topics', () => {
  const SECTIONS: Record<string, string[]> = {
    system_timers: [
      'Arming',
      'Bells and alarms',
      'Zones',
      'Outputs',
      'Power and service',
      'Communications',
      'Keypads',
      'Wireless',
    ],
    system_config: [
      'Bells and sounders',
      'Clock',
      'Keypads',
      'Omitting and arming',
      'Security',
      'Zones',
      'Reporting',
      'Wireless',
      'Power',
      'Other',
    ],
    system_options: [
      'Panel speaker',
      'Alarms',
      'Clock',
      'Communications',
      'Monitor hardware',
    ],
  }
  it('cover every section of the panel-wide lists', () => {
    for (const [resource, sections] of Object.entries(SECTIONS)) {
      const covered = Object.values(TOPICS).flatMap(t => t.parts.filter(p => p.resource === resource).flatMap(p => p.sections))
      expect(sections.filter(s => !covered.includes(s))).toEqual([])
    }
  })
  it('sit in a section of the sidebar', () => {
    for (const t of Object.values(TOPICS))
      expect(NAV_GROUPS).toContain(t.group)
  })
  it('leave only the whole panel-wide lists out of the sidebar', () => {
    const outside = Object.entries(VIEWS).filter(([, v]) => !v.group).map(([k]) => k)
    expect(outside.sort()).toEqual([
      'area_options',
      'system_config',
      'system_options',
      'system_timers',
    ])
    for (const v of Object.values(VIEWS).filter(v => v.group))
      expect(NAV_GROUPS).toContain(v.group)
  })
})

describe('formatTime', () => {
  it('shows the panel\'s own times as the panel has them', () => {
    expect(formatTime('2026-12-03 19:35:54')).toBe('3 Dec 2026, 19:35')
    expect(formatTime('2026-12-03 19:35:54', { seconds: true })).toBe('3 Dec 2026, 19:35:54')
    expect(formatTime('2026-12-03 19:35:54', { date: false, seconds: true })).toBe('19:35:54')
    expect(formatTime('2026-01-09T07:05')).toBe('9 Jan 2026, 07:05')
  })
  it('shows a zoned time in this browser\'s zone', () => {
    const d = new Date(2026, 11, 3, 8, 4, 2)
    expect(formatTime(d.toISOString(), { seconds: true })).toBe('3 Dec 2026, 08:04:02')
  })
  it('passes nonsense through, and a dash for nothing', () => {
    expect(formatTime('soon')).toBe('soon')
    expect(formatTime(null)).toBe('—')
  })
})

describe('notFittedNote', () => {
  it('says what\'s hidden and why', () => {
    expect(notFittedNote(new Set(['arcs']))).toBe('1 page hidden because no alarm receiving centre (ARC) is configured')
    expect(notFittedNote(new Set([
      'arcs',
      'zone_reports',
      'event_reports',
      'reporting',
    ]))).toBe('4 pages hidden because no alarm receiving centre (ARC) is configured')
    expect(notFittedNote(new Set(['zone_reports', 'event_reports', 'reporting']))).toBe('3 pages hidden because no alarm receiving centre (ARC) is configured')
    expect(notFittedNote(new Set(['wireless', 'arcs', 'expanders']))).toBe('3 pages hidden because no wireless devices are learned, no alarm receiving centre (ARC) is configured and no expanders are fitted')
  })
})

describe('helpParts and settingPlace', () => {
  const field = (key: string, ref: string, section = 'Bells') => ({ key, label: key, ref, section } as unknown as Field)
  const resources = [
    {
      key: 'system_config',
      label: 'System config',
      fields: [
        field('global_bells', 'System config 05'),
      ],
    },
  ] as unknown as Resource[]

  it('shows the page, section and manual reference without duplicating a topic title', () => {
    const bell = field('Bell timers', 'System config 05', 'Bells and sounders')
    expect(settingDescription('Bells and sounders', bell)).toBe('Bells and sounders · System config 05')
    expect(settingDescription('System config', bell)).toBe('System config · Bells and sounders · System config 05')
  })
  it('keeps a control timer’s period in its heading and result name', () => {
    const on = field('On at', 'Global options (5.3)', 'Period a')
    const off = field('Off at', 'Global options (5.3)', 'Period b')
    expect(sections([on, off]).map(s => s.name)).toEqual(['Period A', 'Period B'])
    expect(fieldLabel(on)).toBe('Period A · On at')
    expect(fieldLabel(off)).toBe('Period B · Off at')
    expect(settingDescription('Control timers', on)).toBe('Control timers · Global options (5.3)')
  })
  it('finds a communications setting by the meaning of a keypad option', () => {
    const udl = {
      ...field('UDL options', 'UDL options'),
      option_help: { 1: 'A · Require user authorisation' },
    }
    expect(matches(udl, 'Authorisation')).toBe(true)
    expect(matches(udl, 'Control timer')).toBe(false)
  })
  it('links a setting the help names by number', () => {
    const parts = helpParts('Used unless System config option 5 is on, or System config 99.', resources)
    expect(parts.map(p => p.text)).toEqual(['Used unless ', 'System config option 5', ' is on, or System config 99.'])
    expect(parts[1]!.link?.field.key).toBe('global_bells')
    expect(parts[0]!.link).toBeUndefined()
  })
  it('leaves help that names nothing whole', () => {
    expect(helpParts('Plain help.', resources)).toEqual([
      { text: 'Plain help.' },
    ])
  })
  it('goes to the setting\'s own page, found by name', () => {
    const r = resources[0]!
    const place = settingPlace(r, r.fields[0]!)
    expect(place.to.query.find).toBe('global_bells')
    expect(place.to.path.startsWith('/settings/')).toBe(true)
  })
})

describe('namesFirst', () => {
  const items = [
    { label: 'Bell delay', help: 'Before the bell rings' },
    { label: 'Exit mode', help: 'How the bell sounds at the end' },
    { label: 'Bell duration' },
  ]
  it('puts settings named with every word typed first, the rest after, in order', () => {
    expect(namesFirst('bell', items).map(i => i.label)).toEqual(['Bell delay', 'Bell duration', 'Exit mode'])
    expect(namesFirst('Delay  BELL', items).map(i => i.label)).toEqual(['Bell delay', 'Exit mode', 'Bell duration'])
  })
  it('leaves the order alone with nothing typed', () => {
    expect(namesFirst(' ', items)).toBe(items)
  })
})

describe('stored ARC settings', () => {
  const protocol = {
    key: 'protocol',
    options: [
      { value: 0, label: 'Disabled' },
      { value: 1, label: 'Fast Format' },
      { value: 2, label: 'Contact ID' },
    ],
  } as Field
  const channel = {
    key: 'open_close',
    used_when: {
      field: 'protocol',
      in: [1],
    },
  } as Field
  it('shows which protocol leaves a stored field inactive', () => {
    expect(inactiveBecause(channel, { protocol: 0 }, [protocol])).toBe(protocol)
    expect(inactiveBecause(channel, { protocol: 1 }, [protocol])).toBeUndefined()
    expect(inactiveBecause(channel, { protocol: 2 }, [protocol])).toBe(protocol)
  })
  it('keeps settings in view on older services or unfamiliar firmware', () => {
    expect(inactiveBecause(channel, {}, [protocol])).toBeUndefined()
    expect(inactiveBecause(channel, { protocol: 9 }, [protocol])).toBeUndefined()
    expect(inactiveBecause(channel, { protocol: 2 }, [])).toBeUndefined()
    expect(inactiveBecause({ ...channel, used_when: undefined }, { protocol: 2 }, [protocol])).toBeUndefined()
  })
})

describe('commonTimes', () => {
  const timer = (unit: string, max = 999) => ({
    key: 't',
    label: 'T',
    kind: 'int',
    unit,
    max,
  }) as Field
  it('offers times around the one on the panel', () => {
    expect(commonTimes(timer('h'), 0)).toEqual([1, 2, 4, 8, 12, 24])
    expect(commonTimes(timer('h'), 24)).toEqual([4, 8, 12, 24, 48, 72])
    expect(commonTimes(timer('min'), 120)).toEqual([45, 60, 90, 120, 180, 240]) // supervision time
    expect(commonTimes(timer('min'), 15)).toEqual([3, 5, 10, 15, 20, 30]) // bell duration
    expect(commonTimes(timer('s'), 180)).toEqual([60, 90, 120, 180, 240, 300]) // menu time out
    expect(commonTimes(timer('s'), 7)).toEqual([5, 10, 15, 20, 30, 45]) // double knock
  })
  it('keeps to the ends of the list, and the setting\'s limits', () => {
    expect(commonTimes(timer('min'), 0)).toEqual([1, 2, 3, 5, 10, 15])
    expect(commonTimes(timer('min'), 999)).toEqual([45, 60, 90, 120, 180, 240])
    expect(commonTimes(timer('s', 20), 10)).toEqual([5, 10, 15, 20])
  })
  it('offers nothing for other units', () => {
    expect(commonTimes(timer('weeks'), 52)).toEqual([])
  })
})
