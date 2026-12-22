import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { encodeAnswer, findRoute, gatewayHeaders, gatewayRefusal, GZIP_FROM, parseBody, ROUTES, USER_TOKEN_HEADER } from '../server/utils/gateway'

describe('the gateway route table', () => {
  it('lets through only what the app asks', () => {
    expect(findRoute('GET', 'panel')).toBeDefined()
    expect(findRoute('GET', 'config/zones/9')).toBeDefined()
    expect(findRoute('PATCH', 'config/zones/9')).toBeDefined()
    expect(findRoute('POST', 'areas/1/disarm')).toBeDefined()
    expect(findRoute('GET', 'diagnostics/wireless/history')).toBeDefined()
    for (const [m, p] of [
      ['DELETE', 'config/zones/9'],
      ['GET', 'raw'],
      ['POST', 'codes/probe'],
      ['GET', 'codes/watch'],
      ['POST', 'panel'],
      ['GET', '../v1/panel'],
      ['POST', 'areas/1/arm/x'],
      ['GET', 'diagnostics/zones/history'],
      ['POST', 'diagnostics/wireless/history'],
    ])
      expect(findRoute(m!, p!), `${m} ${p}`).toBeUndefined()
  })

  it('sends on only what the service takes, with who from the sign-in', () => {
    const { route, match } = findRoute('POST', 'areas/2/disarm')!
    expect(route.body!({ code: '1234', by: 'someone else', extra: 1 }, 'Dan', match)).toEqual({ code: '1234', by: 'Dan' })
    const patch = findRoute('PATCH', 'config/system_config/1')!
    expect(patch.route.body!({
      values: { nvm: 1 },
      confirm_risk: true,
    }, 'Dan', patch.match))
      .toEqual({
        values: { nvm: 1 },
        expect: undefined,
        by: 'Dan',
        confirm_risk: true,
      })
    expect(patch.route.body!({
      values: { nvm: 1 },
      confirm_risk: 'yes',
    }, 'Dan', patch.match).confirm_risk).toBe(false)
    const key = findRoute('POST', 'keypad')!
    expect(key.route.body!({ key: '1', via: 'udl', keypad: 3 }, 'Dan', key.match)).toEqual({ key: '1' })
  })

  it('never logs a code', () => {
    for (const [m, p, body] of [
      [
        'POST',
        'areas/1/disarm',
        { code: '9876' },
      ],
      [
        'POST',
        'zones/9/omit',
        { code: '9876' },
      ],
      [
        'POST',
        'users/5/code',
        { code: '9876', authority: '9876' },
      ],
    ] as const) {
      const { route, match } = findRoute(m, p)!
      expect(route.log?.(body as Record<string, unknown>, 'Dan', match) ?? '').not.toContain('9876')
    }
  })

  it('starts the panel\'s tests with outputs, and no code, and says which', () => {
    const speaker = findRoute('POST', 'tests/speaker/start')!
    expect(speaker.route.body!({ code: '9876', volume: 3, method: 'keypad' }, 'Dan', speaker.match))
      .toEqual({
        seconds: undefined,
        outputs: undefined,
        by: 'Dan',
      })
    expect(speaker.route.log!({ code: '9876', volume: 3 }, 'Dan', speaker.match)).toBe('Dan starts the speaker test')
    const digi = findRoute('POST', 'tests/digi_outputs/start')!
    expect(digi.route.body!({
      outputs: [2, 8],
    }, 'Dan', digi.match).outputs).toEqual([2, 8])
    expect(digi.route.log!({
      outputs: [2, 8],
    }, 'Dan', digi.match)).toBe('Dan starts the digi outputs test (outputs 2, 8)')
    for (const outputs of [
      [],
      [0],
      [9],
      ['1'],
      'all',
    ])
      expect(() => digi.route.body!({ outputs }, 'Dan', digi.match)).toThrow('Which outputs?')
  })

  it('refuses a body of the wrong shape', () => {
    const { route, match } = findRoute('POST', 'areas/1/chime')!
    expect(() => route.body!({ on: 'yes' }, 'Dan', match)).toThrow('On or off?')
  })

  it('switches PC outputs 1 to 8 only, as the signed-in user', () => {
    const { route, match } = findRoute('POST', 'outputs/pc/2')!
    expect(route.body!({ on: true, by: 'someone else', extra: 1 }, 'Dan', match)).toEqual({ on: true, by: 'Dan' })
    expect(route.log!({ on: false }, 'Dan', match)).toBe('Dan turns PC output 2 off')
    expect(() => route.body!({}, 'Dan', match)).toThrow('On or off?')
    expect(findRoute('POST', 'outputs/pc/9')).toBeUndefined()
    expect(findRoute('POST', 'outputs/pc/0')).toBeUndefined()
  })

  it('switches control timers 1 to 4 only', () => {
    const { route, match } = findRoute('POST', 'timers/4')!
    expect(route.body!({ on: false }, 'Dan', match)).toEqual({ on: false, by: 'Dan' })
    expect(route.log!({ on: true }, 'Dan', match)).toBe('Dan turns control timer 4 on')
    expect(findRoute('POST', 'timers/5')).toBeUndefined()
  })
})

describe('backups', () => {
  it('sends a backup file on to compare, and nothing else as a file', () => {
    const cmp = findRoute('POST', 'backups/compare')!
    expect(cmp.route.file?.log('Dan', cmp.match)).toBe('Dan compares a backup with the panel')
    expect(cmp.route.body).toBeUndefined()
    expect(findRoute('GET', 'snapshots/3/wintex')).toBeDefined()
    expect(findRoute('GET', 'snapshots/x/wintex')).toBeUndefined()
    expect(findRoute('POST', 'backups/compare/x')).toBeUndefined()
  })

  it('puts back only the plan, as the signed-in user', () => {
    const { route, match } = findRoute('POST', 'backups/restore')!
    const plan = [
      {
        resource: 'zones',
        number: 9,
        values: { name: 'Hall' },
        expect: { name: 'Front' },
      },
    ]
    expect(route.body!({ plan, by: 'x', confirm_risk: 'yes' }, 'Dan', match)).toEqual({ plan, by: 'Dan', confirm_risk: false })
    expect(route.log!({ plan, confirm_risk: true }, 'Dan', match)).toBe('Dan puts back 1 item from a backup (risk confirmed)')
    expect(() => route.body!({ plan: 'all' }, 'Dan', match)).toThrow()
    // A later part of a long restore keeps the first part's group, and only a restore group.
    expect(route.body!({ plan, group: 'restore-17' }, 'Dan', match)).toEqual({
      plan,
      by: 'Dan',
      confirm_risk: false,
      group: 'restore-17',
    })
    expect(route.body!({ plan, group: 'other' }, 'Dan', match)).toEqual({ plan, by: 'Dan', confirm_risk: false })
    // The codes in the parts still to come go along, and never into the log.
    const codes = { 9: '1357', 10: '' }
    expect(route.body!({ plan, codes_to_come: codes }, 'Dan', match)).toMatchObject({ codes_to_come: codes })
    expect(route.log!({
      plan: [
        {
          resource: 'users',
          number: 9,
          values: { code: '2468' },
        },
      ],
      codes_to_come: codes,
    }, 'Dan', match)).not.toMatch(/1357|2468/)
    for (const bad of [
      { 9: '12' },
      { x: '1357' },
      { 9: 1357 },
      ['1357'],
      'all',
    ])
      expect(() => route.body!({ plan, codes_to_come: bad }, 'Dan', match)).toThrow()
  })
  it('undoes a whole restore by its group only', () => {
    const { route, match } = findRoute('POST', 'writes/undo-group')!
    expect(route.body!({ group: 'restore-17', extra: 1 }, 'Dan', match)).toEqual({ group: 'restore-17', by: 'Dan' })
    expect(() => route.body!({ group: '../x' }, 'Dan', match)).toThrow()
  })
})

describe('parseBody', () => {
  it('takes a JSON object', () => {
    expect(parseBody('{"a":1}')).toEqual({ a: 1 })
    expect(parseBody(undefined)).toEqual({})
  })
  it('refuses anything else with a 400', () => {
    for (const bad of ['{', '[1]', '"x"', 'null'])
      expect(() => parseBody(bad)).toThrow(expect.objectContaining({ statusCode: 400 }))
  })
})

describe('the user\'s own sign-in', () => {
  it('goes to the gateway with every change, never with a read', () => {
    for (const route of ROUTES) {
      const headers = gatewayHeaders(route.method, 'gw-token', 'user-token', 'application/json')
      expect(headers.Authorization, route.path.source).toBe('Bearer gw-token')
      if (route.method === 'GET')
        expect(headers[USER_TOKEN_HEADER], route.path.source).toBeUndefined()
      else
        expect(headers[USER_TOKEN_HEADER], route.path.source).toBe('user-token')
    }
    // The event streams are reads.
    expect(gatewayHeaders('GET', 'gw-token', undefined)).toEqual({ Authorization: 'Bearer gw-token' })
  })

  it('sends the user back to sign in only when the gateway says the sign-in is at fault', () => {
    expect(gatewayRefusal(401, JSON.stringify({ error: 'sign in to Home Assistant again', code: 'signin_required' }))?.statusCode).toBe(401)
    // The gateway token is wrong: not the user's to fix.
    expect(gatewayRefusal(401, JSON.stringify({ error: 'missing or wrong token' }))?.statusCode).toBe(502)
    expect(gatewayRefusal(401, 'not json')?.statusCode).toBe(502)
    // Anything else goes through as the gateway sent it (not_admin, signin_paused...).
    expect(gatewayRefusal(403, JSON.stringify({ code: 'not_admin' }))).toBeUndefined()
    expect(gatewayRefusal(503, JSON.stringify({ code: 'signin_unavailable' }))).toBeUndefined()
  })
})

describe('answers to the browser', () => {
  const long = JSON.stringify({
    items: Array.from({ length: 200 }, (_, i) => ({ number: i, name: 'Zone' })),
  })

  it('gzips a long answer for a browser that takes gzip', () => {
    expect(long.length).toBeGreaterThan(GZIP_FROM)
    const a = encodeAnswer(long, 'gzip, deflate, br, zstd')
    expect(a.gzip).toBe(true)
    expect(gunzipSync(a.body as Uint8Array).toString()).toBe(long)
    expect((a.body as Uint8Array).length).toBeLessThan(long.length / 4)
  })

  it('sends short answers, and any to a browser without gzip, as they are', () => {
    expect(encodeAnswer('{"ok":true}', 'gzip')).toEqual({ body: '{"ok":true}', gzip: false })
    expect(encodeAnswer(long, undefined)).toEqual({ body: long, gzip: false })
    expect(encodeAnswer(long, 'br')).toEqual({ body: long, gzip: false })
  })
})
