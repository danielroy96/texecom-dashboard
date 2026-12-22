import { describe, expect, it } from 'vitest'
import { activeSensors, backupRating, backupRoutes, compareWirelessHealth, deviceBadges, deviceConditions, deviceIcon, lastMessage, latestOutputs, matchesActivity, matchesWireless, messageAge, networkDeviceInUse, radioJamming, receiverProblems, reportedMode, signalPath, timerActions, wirelessNotes, wirelessProblems, wirelessReadNotice, wirelessSummary, wirelessWarnings } from '~/utils/diagnostics'
import { wirelessLearned } from '~/utils/format'

describe('network device visibility', () => {
  const absent = { fitted: false, present: false, confirmed: false }

  it('shows fitted, newly present and lost devices even without a configured name', () => {
    expect(networkDeviceInUse({ ...absent, fitted: true }, false)).toBe(true)
    expect(networkDeviceInUse({ ...absent, present: true }, false)).toBe(true)
    expect(networkDeviceInUse({ ...absent, confirmed: true }, false)).toBe(true)
    expect(networkDeviceInUse(absent, true)).toBe(false)
  })

  it('distinguishes empty slots from unavailable readings, unconfirmed devices and simultaneous faults', () => {
    const empty = { ...absent, missing: false, tamper: false }
    expect(deviceBadges(null)).toEqual([
      { label: 'Unknown', color: 'neutral' },
    ])
    expect(deviceBadges(empty)).toEqual([
      { label: 'Not fitted', color: 'neutral' },
    ])
    expect(deviceBadges({ ...empty, fitted: true })[0]?.label).toBe('Not present')
    expect(deviceBadges({ ...empty, present: true })[0]?.label).toBe('Unconfirmed')
    expect(deviceBadges({ ...empty, present: true, confirmed: true })[0]?.label).toBe('Present')
    expect(deviceBadges({
      ...empty,
      confirmed: true,
      missing: true,
      tamper: true,
    }).map(b => b.label)).toEqual(['Lost', 'Tamper'])
  })

  it('only uses the fallback when live status is unavailable', () => {
    expect(networkDeviceInUse(null, true)).toBe(true)
    expect(networkDeviceInUse(null, false)).toBe(false)
  })
})

describe('zone activity search', () => {
  const door = {
    zone: 12,
    name: 'Rear Door',
    type_name: 'Entry/Exit 1',
    wireless: true,
  }

  it('matches panel zone numbers without including other zones or their types', () => {
    for (const query of [
      '12',
      'Z12',
      'Zone #12',
      '#12',
      'zone 012',
    ])
      expect(matchesActivity(door, 'Open', query)).toBe(true)
    expect(matchesActivity(door, 'Open', '1')).toBe(false)
  })

  it('finds words across the zone name, type and live state', () => {
    expect(matchesActivity(door, 'Open', 'door wireless ENTRY open')).toBe(true)
    expect(matchesActivity(door, 'Omitted', 'open')).toBe(false)
    expect(matchesActivity({ ...door, wireless: null }, 'Unknown', 'wireless')).toBe(false)
  })
})

describe('wireless diagnostics', () => {
  const radio = { low_battery: false, tamper: false, over_an_hour: false }
  const normal = {
    low_battery: false,
    supervision_fault: false,
    signal: 30,
    radio,
  }

  it('finds a device by zone, number, model, ID, or warning without conflating the two numbers', () => {
    const door = {
      zone: 9,
      name: 'Front Door',
      type_name: 'Entry/Exit 1',
      radio: { type_name: 'Contact', model: 'Premier Elite Micro Contact-W' },
      device: { device_id: '200001' },
      problems: [
        { label: 'Low battery' },
      ],
    }
    for (const word of [
      '',
      '9',
      'Z9',
      'Zone 9',
      'Device 1',
      'door front',
      'Micro contact',
      '200001',
      'Low Battery',
    ])
      expect(matchesWireless(door, word)).toBe(true)
    for (const word of [
      '1',
      '90',
      'Device 9',
      'Zone 1',
      'Door fault',
    ])
      expect(matchesWireless(door, word)).toBe(false)
    const unknown = {
      ...door,
      name: '',
      radio: null,
      device: null,
      problems: [],
    }
    expect(matchesWireless(unknown, 'Zone 9')).toBe(true)
    expect(matchesWireless(unknown, 'Contact')).toBe(false)
    expect(matchesWireless(unknown, 'Contact', 'Contact')).toBe(true)
    expect(matchesWireless({
      ...door,
      notes: wirelessNotes({ updating: true }),
    }, 'front updating')).toBe(true)
  })

  it('distinguishes missing readings from a weak link and includes zero signal', () => {
    expect(wirelessWarnings({ ...normal, signal: null, radio: null }).needsAttention).toBe(false)
    expect(wirelessWarnings(normal).needsAttention).toBe(false)
    for (const signal of [0, 29])
      expect(wirelessWarnings({ ...normal, signal })).toMatchObject({ weak: true, needsAttention: true, supervision: false })
  })

  it('puts faults before warnings, missing readings and healthy devices when sorting worst first', () => {
    const good = { reported: true, problems: [] }
    const missing = { reported: false, problems: [] }
    const warning = {
      reported: true,
      problems: [
        { color: 'warning' },
        { color: 'warning' },
      ],
    }
    const fault = {
      reported: true,
      problems: [
        { color: 'error' },
      ],
    }
    expect([warning, good, fault, missing].sort(compareWirelessHealth).reverse()).toEqual([fault, warning, missing, good])
  })

  it('sorts last messages consistently even when the panel has stopped counting', () => {
    expect(messageAge({ over_an_hour: false, last_message_seconds: 15 })).toBe(15)
    expect(messageAge({ over_an_hour: true, last_message_seconds: null })).toBe(3600)
    expect(messageAge({ over_an_hour: false, last_message_seconds: null })).toBe(Infinity)
  })

  it('keeps old messages in view without calling them supervision faults', () => {
    expect(wirelessWarnings({
      ...normal,
      radio: { ...radio, over_an_hour: true },
    }))
      .toMatchObject({ late: true, supervision: false, needsAttention: true })
  })

  it('counts a device as quiet once it has missed a check-in, before the panel stops counting', () => {
    const late = (last_message_seconds: number | null) => wirelessWarnings({
      ...normal,
      radio: { ...radio, last_message_seconds },
    }).late
    expect([null, 0, 900, 1200].map(late)).toEqual([false, false, false, false])
    expect(late(1215)).toBe(true)
  })

  it('warns of no backup route only when reported, and other devices could have been in range', () => {
    const alone = (in_range: number[] | null, neighbours: boolean, via: number[] | null = null) => wirelessWarnings({
      ...normal,
      radio: { ...radio, in_range, via },
    }, neighbours)
    expect(alone([], true)).toMatchObject({ alone: true, needsAttention: true })
    // The only one in range is the repeater it already depends on.
    expect(alone([10], true, [10]).alone).toBe(true)
    expect(alone([10], true).alone).toBe(false)
    expect(alone(null, true).alone).toBe(false)
    expect(alone([], false).alone).toBe(false)
    expect(wirelessWarnings({ ...normal, radio: null }, true).alone).toBe(false)
  })

  it('includes tamper, supervision and either source of low battery independently', () => {
    expect(wirelessWarnings({
      ...normal,
      radio: { ...radio, tamper: true },
    })).toMatchObject({ tamper: true, needsAttention: true })
    expect(wirelessWarnings({ ...normal, supervision_fault: true, radio: null })).toMatchObject({ supervision: true, needsAttention: true })
    expect(wirelessWarnings({ ...normal, low_battery: true, radio: null })).toMatchObject({ battery: true, needsAttention: true })
    expect(wirelessWarnings({
      ...normal,
      radio: { ...radio, low_battery: true },
    })).toMatchObject({ battery: true, needsAttention: true })
  })
})

describe('wireless devices', () => {
  it('names each hop, and copes with a service that only counts repeaters', () => {
    const name = (z: number) => z === 10
      ? 'Landing'
      : `Zone ${z}`
    expect(signalPath({
      signal: [77, 100],
      via: [10],
    }, name, () => 'i-lucide-person-walking')).toEqual([
      { to: 'Landing', level: 77, icon: 'i-lucide-person-walking' },
      { to: 'The receiver', level: 100, icon: 'i-lucide-radio-tower' },
    ])
    expect(signalPath({
      signal: [77, 100],
    }, name, () => 'i-lucide-person-walking')[0]).toMatchObject({ to: 'Repeater 1', icon: 'i-lucide-repeat-2' })
    expect(signalPath(null, name)).toEqual([])
  })

  it('counts backup routes without the repeater in use, and tells none from not reported', () => {
    expect(backupRoutes({
      in_range: [9, 10, 11],
      via: [10],
    })).toEqual([9, 11])
    expect(backupRoutes({ in_range: [] })).toEqual([])
    expect(backupRoutes({ in_range: null })).toBeNull()
    expect(backupRoutes(null)).toBeNull()
  })

  it('rates backup routes by how many there are, and not at all when not reported', () => {
    const rating = (in_range: number[] | null) => backupRating({ in_range })?.label ?? null
    expect([
      null,
      [],
      [9],
      [9, 10],
      [9, 10, 11],
    ].map(rating)).toEqual([null, 'None', 'Fair', 'Good', 'Good'])
  })

  it('notes a walk test or a mode change without calling it a problem', () => {
    expect(wirelessNotes({ walk_test: true, updating: true }).map(n => n.label)).toEqual(['Walk test', 'Updating'])
    expect(wirelessNotes({ walk_test: false, updating: false })).toEqual([])
    expect(wirelessNotes({})).toEqual([]) // an older service
    expect(wirelessNotes(null)).toEqual([])
  })

  it('names the mode a device reports, if it has said', () => {
    expect(reportedMode({ mode: 'asleep' })).toBe('Asleep')
    expect(reportedMode({ mode: '' })).toBeNull()
    expect(reportedMode({})).toBeNull()
    expect(reportedMode(null)).toBeNull()
  })

  it('asks for attention when a device reports a fault in itself', () => {
    const warnings = wirelessWarnings({
      low_battery: false,
      supervision_fault: false,
      signal: 90,
      radio: {
        low_battery: false,
        tamper: false,
        fault: true,
        over_an_hour: false,
      },
    })
    expect(warnings.needsAttention).toBe(true)
    expect(wirelessProblems(warnings).map(p => p.label)).toEqual(['Device fault'])
  })

  it('lists problems worst first, and none for a healthy device', () => {
    const healthy = {
      tamper: false,
      supervision: false,
      battery: false,
      weak: false,
      late: false,
      alone: false,
      others: [],
      needsAttention: false,
    }
    expect(wirelessProblems(healthy)).toEqual([])
    expect(wirelessProblems({ ...healthy, battery: true, supervision: true }).map(p => p.label)).toEqual(['Supervision fault', 'Low battery'])
  })

  it('shows what only some models report', () => {
    const beam = {
      low_battery: true,
      tamper: false,
      over_an_hour: false,
      conditions: [
        { key: 'disqualified', label: 'Poor visibility (DQ)', active: true },
        { key: 'sensor_battery', label: 'Low sensor battery', active: true },
        { key: 'module_battery', label: 'Low radio module battery', active: false },
      ],
    }
    const warnings = wirelessWarnings({
      low_battery: false,
      supervision_fault: false,
      signal: 90,
      radio: beam,
    })
    expect(warnings.needsAttention).toBe(true)
    // It says which battery, so there's no general "Low battery" too.
    expect(wirelessProblems(warnings).map(p => p.label)).toEqual(['Poor visibility (DQ)', 'Low sensor battery'])
    expect(deviceConditions(beam, warnings).map(c => `${c.name}: ${c.value}`))
      .toEqual(['Sensor battery: Low', 'Radio module battery: OK', 'Poor visibility (DQ): Yes'])
  })

  it('shows the usual battery and fault rows, and those of an older service', () => {
    const radio = {
      low_battery: false,
      tamper: false,
      fault: false,
      over_an_hour: false,
    }
    // Low by the panel's log, though not by the last message.
    const warnings = wirelessWarnings({
      low_battery: true,
      supervision_fault: false,
      signal: 90,
      radio,
    })
    const rows = ['Battery: Low', 'Device fault: No']
    expect(deviceConditions(radio, warnings).map(c => `${c.name}: ${c.value}`)).toEqual(rows)
    expect(deviceConditions({
      ...radio,
      conditions: [
        { key: 'fault', label: 'Device fault', active: false },
        { key: 'battery', label: 'Low battery', active: false },
      ],
    }, warnings).map(c => `${c.name}: ${c.value}`)).toEqual(rows)
  })

  it('says which sensor of a multi-sensor device is detecting', () => {
    const shock = { label: 'Shock', active: true }
    expect(activeSensors({
      sensors: [
        { label: 'Contact', active: false },
        shock,
      ],
    })).toEqual(['Shock'])
    expect(activeSensors({
      sensors: [shock],
    })).toEqual([])
    expect(activeSensors({ sensors: null })).toEqual([])
    expect(activeSensors(null)).toEqual([])
  })

  it('lists what is wrong with a receiver', () => {
    const receiver = {
      name: '',
      expander: 1,
      first_zone: 9,
      last_zone: 40,
      version: '3.1.15',
      network: 5,
      frequency_mhz: 868,
      tamper: false,
      jamming: false,
      network_clash: false,
    }
    expect(radioJamming({
      receivers: [receiver],
      jamming: false,
    })).toBeNull()
    expect(radioJamming({ jamming: true })?.label).toMatch(/no restore logged/)
    expect(radioJamming({
      receivers: [receiver],
      jamming: true,
    })?.color).toBe('warning')
    expect(radioJamming({
      receivers: [
        { ...receiver, jamming: true },
      ],
      jamming: null,
    })?.color).toBe('error')
    expect(radioJamming({
      receivers: [
        { ...receiver, jamming: true },
      ],
      jamming: true,
    })?.label).toBe('Radio jamming')
    expect(receiverProblems(receiver)).toEqual([])
    expect(receiverProblems({ ...receiver, tamper: true, network_clash: true }).map(p => p.label)).toEqual(['Tamper', 'Network number clash'])
  })

  it('treats a cleared type as no device, even with its ID left behind', () => {
    expect(wirelessLearned({ device_id: '023C01', device_type: 1 })).toBe(true)
    expect(wirelessLearned({ device_id: '023C01', device_type: null })).toBe(false)
    expect(wirelessLearned({ device_id: '023C01' })).toBe(true) // the type isn't mapped on every model
    expect(wirelessLearned({ device_id: '', device_type: 1 })).toBe(false)
  })

  it('says when a device was last heard from', () => {
    expect(lastMessage(null)).toBe('—')
    expect(lastMessage({ over_an_hour: false, last_message_seconds: 270 }, true)).toBe('5 min before last read')
    expect(lastMessage({ over_an_hour: true, last_message_seconds: null }, true)).toBe('Over an hour before last read')
    expect(lastMessage({ over_an_hour: true, last_message_seconds: null })).toBe('Over an hour ago')
    expect(lastMessage({ over_an_hour: false, last_message_seconds: null })).toBe('Not since the panel started')
    expect(lastMessage({ over_an_hour: false, last_message_seconds: 15 })).toBe('Under a minute ago')
    expect(lastMessage({ over_an_hour: false, last_message_seconds: 270 })).toBe('5 min ago')
  })
})

describe('output readings', () => {
  it('keeps the latest reading per bank, regardless of response order or time zone', () => {
    const first = {
      location: 1,
      name: 'Digi',
      state: 0,
      at: '2026-12-21T09:00:00+01:00',
    }
    const second = { ...first, state: 4, at: '2026-12-21T08:01:00Z' }
    const panel = { ...first, location: 2, name: 'Panel' }
    expect(latestOutputs([first, panel], [second]).get(1)).toEqual(second)
    const afterRefresh = latestOutputs([second], [first, panel])
    expect(afterRefresh.get(1)).toEqual(second)
    expect(afterRefresh.get(2)).toEqual(panel)
  })

  const timer = {
    number: 1,
    on: false,
    outputs: [],
    arms: [],
    disarms: [],
    locks_out: [],
  }
  const name = (n: number) => `Panel output ${n}`
  it('distinguishes incomplete assignments from an unused timer', () => {
    expect(timerActions(timer, name, true)).toBe('Assignments unavailable')
    expect(timerActions(timer, name, false)).toBe('No assignments')
    expect(timerActions({
      ...timer,
      outputs: [2],
    }, name, true)).toBe('Drives Panel output 2')
  })

  it('names individual areas and keeps area numbers beyond Z legible', () => {
    expect(timerActions({
      ...timer,
      arms: [1],
      disarms: [2, 26, 27, 32],
    }, name, false))
      .toBe('Arms Area A · Disarms Areas B, Z, 27, 32')
  })
})

describe('wireless read notices', () => {
  const none = {
    zones: [],
    config_error: null,
    live_error: null,
    signal_mapped: true,
  }

  it('distinguishes an empty network from a failed read and a failed refresh', () => {
    const error = new Error('No response')
    expect(wirelessReadNotice(none, null)).toBeNull()
    expect(wirelessReadNotice(null, error)).toMatchObject({ title: 'Wireless readings unavailable', color: 'error' })
    expect(wirelessReadNotice(none, error)).toMatchObject({ title: 'Showing the last wireless readings', color: 'warning' })
  })

  it('does not treat a busy panel or a missing radio read as an empty network', () => {
    expect(wirelessReadNotice({
      ...none,
      config_error: { code: 'udl_busy', error: 'Busy' },
    }, null)).toMatchObject({ icon: 'i-lucide-hourglass', color: 'warning' })
    expect(wirelessReadNotice({
      ...none,
      live_error: { error: 'Link down' },
    }, null)).toMatchObject({ description: 'Link down', color: 'warning' })
  })
})

describe('wirelessSummary', () => {
  const device = (zone: number, signal: number | null, radio: Record<string, unknown> | null) => {
    const reading = {
      zone,
      name: '',
      signal,
      low_battery: false,
      supervision_fault: false,
      radio: radio && {
        low_battery: false,
        tamper: false,
        over_an_hour: false,
        last_message_seconds: 60,
        ...radio,
      },
    } as unknown as Parameters<typeof wirelessSummary>[0][number] & Parameters<typeof wirelessWarnings>[0]
    return {
      ...reading,
      warnings: wirelessWarnings(reading),
    }
  }
  const values = (rows: ReturnType<typeof device>[]) => wirelessSummary(rows).checks.map(c => `${c.name}: ${c.value}`)

  it('says all is well only for the devices it has heard from', () => {
    expect(values([
      device(9, 80, {}),
      device(10, 70, {}),
    ])).toEqual(['Batteries: All OK', 'Supervision: All OK', 'Tampers: All OK'])
    expect(values([
      device(9, 80, {}),
      device(10, null, null),
    ])).toEqual(['Batteries: 1 of 2 OK', 'Supervision: 1 of 2 OK', 'Tampers: 1 of 2 OK'])
    expect(wirelessSummary([
      device(9, 80, {}),
      device(10, null, null),
    ]).checks.every(check => check.color === 'neutral')).toBe(true)
    expect(values([
      device(9, null, null),
    ])).toEqual(['Batteries: Unknown', 'Supervision: Unknown', 'Tampers: Unknown'])
  })

  it('keeps warnings and qualifies normal readings after a refresh fails', () => {
    const rows = [
      device(9, 80, { low_battery: true }),
      device(10, 70, {}),
    ]
    expect(wirelessSummary(rows, true).checks.map(c => [c.color, c.value])).toEqual([
      ['warning', '1 low'],
      ['neutral', 'OK at last read'],
      ['neutral', 'OK at last read'],
    ])
  })

  it('counts a message older than an hour but waits for the first message after power-up', () => {
    const rows = [
      device(9, 64, { last_message_seconds: null, over_an_hour: true }),
      device(10, null, { last_message_seconds: null }),
    ]
    expect(values(rows)).toEqual(['Batteries: 1 of 2 OK', 'Supervision: 1 of 2 OK', 'Tampers: 1 of 2 OK'])
    expect(wirelessSummary(rows).quietest?.zone).toBe(10)
  })

  it('counts problems, a sensor or module battery included', () => {
    const module = {
      conditions: [
        { key: 'module_battery', label: 'Low module battery', active: true },
      ],
    }
    expect(values([
      device(9, 80, { low_battery: true, tamper: true }),
      device(10, 70, module),
    ]))
      .toEqual(['Batteries: 2 low', 'Supervision: All OK', 'Tampers: 1 open'])
  })

  it('finds the weakest signal, zero included, and the device quiet for longest', () => {
    const rows = [
      device(9, 80, { last_message_seconds: 900 }),
      device(10, 0, { last_message_seconds: 30 }),
      device(11, null, null),
    ]
    expect(wirelessSummary(rows)).toMatchObject({
      weakest: { zone: 10 },
      quietest: { zone: 9 },
    })
    expect(wirelessSummary([
      ...rows,
      device(12, 90, { over_an_hour: true }),
    ]).quietest?.zone).toBe(12)
    expect(wirelessSummary([
      device(11, null, null),
    ])).toMatchObject({ weakest: null, quietest: null })
  })
})

describe('deviceIcon', () => {
  const sensor = (label: string) => ({ label, active: false })
  it('shows a door as open or closed, whichever kind of device has the contact', () => {
    expect(deviceIcon({ type: 2, sensors: null })).toBe('i-lucide-door-closed')
    expect(deviceIcon({
      type: 2,
      sensors: [
        sensor('Contact'),
      ],
    }, true)).toBe('i-lucide-door-open')
    expect(deviceIcon({
      type: 3,
      sensors: [
        sensor('Magnet contact'),
        sensor('Shock'),
      ],
    }, true)).toBe('i-lucide-door-open')
  })
  it('goes by the type for the rest, with a plain one for a device it does not know', () => {
    expect(deviceIcon({
      type: 1,
      sensors: [
        sensor('Movement'),
      ],
    }, true)).toBe('i-lucide-person-walking')
    expect(deviceIcon({
      type: 3,
      sensors: [
        sensor('Shock'),
      ],
    })).toBe('i-lucide-vibrate')
    expect(deviceIcon({ type: 14, sensors: [] })).toBe('i-lucide-radio')
    expect(deviceIcon(null)).toBe('i-lucide-radio')
  })
})
