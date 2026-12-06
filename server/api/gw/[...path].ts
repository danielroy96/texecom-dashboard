/**
 * The gateway, passed through: only the requests the app makes, with the gateway token added
 * here. texecom-service does the real checks (writes off, verified fields only, every area
 * disarmed, expected values); this keeps the browser to the parts of the API the app needs.
 */
const ALLOWED: Array<[string, RegExp]> = [
  ['GET', /^(panel|state|schema|log|display\/screens|alerts|clock|snapshots|chime|outputs|tests)$/],
  ['GET', /^config\/[a-z_]+(?:\/\d+)?$/],
  ['GET', /^snapshots\/\d+\/diff\/\d+$/],
  ['GET', /^diagnostics\/(?:devices|zones|wireless)$/],
  ['GET', /^writes$/],
  ['POST', /^writes\/\d+\/undo$/],
  ['PATCH', /^config\/[a-z_]+\/\d+$/],
  ['POST', /^(keypad|keypad\/message|snapshots|clock)$/],
  ['POST', /^areas\/\d+\/(?:reset|arm|disarm|chime)$/],
  ['POST', /^zones\/\d+\/(?:omit|reinstate)$/],
  ['POST', /^tests\/(?:[a-z]+\/start|stop)$/],
  ['POST', /^users\/\d+\/code$/],
]

export default defineEventHandler(async (event) => {
  const path = getRouterParam(event, 'path') ?? ''
  const method = event.method
  if (!ALLOWED.some(([m, re]) => m === method && re.test(path)))
    throw createError({ statusCode: 404, statusMessage: 'No such endpoint' })

  const { gatewayUrl, gatewayToken } = useRuntimeConfig()
  const query = getRequestURL(event).search
  let body = method === 'GET'
    ? undefined
    : await readRawBody(event)
  if (path === 'keypad') {
    // Just the key: the gateway's other options (which keypad, UDL or Connect) stay its own.
    // Never logged: a run of digits is someone's code.
    const key = (JSON.parse(body || '{}') as { key?: unknown }).key
    if (typeof key !== 'string')
      throw createError({ statusCode: 400, statusMessage: 'Which key?' })
    body = JSON.stringify({ key })
  }
  else if (method === 'PATCH') { // an audit trail of who changed what, in the container log
    // Who: from this app's sign-in (never the browser's say), for the service's write journal.
    const sent = JSON.parse(body || '{}') as { values?: unknown, expect?: unknown }
    const by = event.context.user?.name ?? 'the app'
    body = JSON.stringify({ values: sent.values, expect: sent.expect, by })
    // eslint-disable-next-line no-console
    console.info(`[gateway] ${by} changes ${path}: ${JSON.stringify(sent.values)}`)
  }
  else if (method === 'POST' && /^writes\/\d+\/undo$/.test(path)) {
    const by = event.context.user?.name ?? 'the app'
    body = JSON.stringify({ by })
    // eslint-disable-next-line no-console
    console.info(`[gateway] ${by} undoes write ${path.split('/')[1]}`)
  }
  else if (method === 'POST' && /^areas\/\d+\/(?:arm|disarm)$/.test(path)) {
    // Only what the service needs, and who's asking from this app's sign-in (never the
    // browser's say). The code is checked by the service and never logged here.
    const sent = JSON.parse(body || '{}') as { mode?: unknown, code?: unknown }
    const by = event.context.user?.name ?? 'the app'
    const area = path.split('/')[1]
    if (path.endsWith('/arm')) {
      if (typeof sent.mode !== 'string')
        throw createError({ statusCode: 400, statusMessage: 'Which arm?' })
      body = JSON.stringify({ mode: sent.mode, by })
      // eslint-disable-next-line no-console
      console.info(`[gateway] ${by} sets area ${area} (${sent.mode})`)
    }
    else {
      if (typeof sent.code !== 'string')
        throw createError({ statusCode: 400, statusMessage: 'Enter a code' })
      body = JSON.stringify({ code: sent.code, by })
      // eslint-disable-next-line no-console
      console.info(`[gateway] ${by} unsets area ${area}`)
    }
  }
  else if (method === 'POST' && /^zones\/\d+\/(?:omit|reinstate)$/.test(path)) {
    // Like an unset: the user's code (checked by the service, never logged) and who's asking.
    const sent = JSON.parse(body || '{}') as { code?: unknown }
    if (typeof sent.code !== 'string')
      throw createError({ statusCode: 400, statusMessage: 'Enter a code' })
    const by = event.context.user?.name ?? 'the app'
    body = JSON.stringify({ code: sent.code, by })
    const [, zone, action] = path.split('/')
    // eslint-disable-next-line no-console
    console.info(`[gateway] ${by} ${action === 'omit'
      ? 'omits'
      : 'reinstates'} zone ${zone}`)
  }
  else if (method === 'POST' && /^users\/\d+\/code$/.test(path)) {
    // A user's new code (or "" to clear it) and the code of whoever's allowed to set it: both go
    // straight to the service, which checks them. Neither is ever logged here.
    const sent = JSON.parse(body || '{}') as { code?: unknown, authority?: unknown }
    if (typeof sent.code !== 'string' || typeof sent.authority !== 'string')
      throw createError({ statusCode: 400, statusMessage: 'Enter the codes' })
    const by = event.context.user?.name ?? 'the app'
    body = JSON.stringify({ code: sent.code, authority: sent.authority, by })
    // eslint-disable-next-line no-console
    console.info(`[gateway] ${by} ${sent.code ? 'sets' : 'clears'} the code of user ${path.split('/')[1]}`)
  }
  else if (method === 'POST' && path.startsWith('tests/')) {
    // A panel test: the user's code (checked by the service, never logged), how long, and who's
    // asking. Stop takes only who.
    const sent = JSON.parse(body || '{}') as { code?: unknown, seconds?: unknown }
    const by = event.context.user?.name ?? 'the app'
    if (path === 'tests/stop') {
      body = JSON.stringify({ by })
      // eslint-disable-next-line no-console
      console.info(`[gateway] ${by} stops the running test`)
    }
    else {
      if (typeof sent.code !== 'string')
        throw createError({ statusCode: 400, statusMessage: 'Enter a code' })
      const seconds = typeof sent.seconds === 'number'
        ? sent.seconds
        : undefined
      body = JSON.stringify({ code: sent.code, seconds, by })
      // eslint-disable-next-line no-console
      console.info(`[gateway] ${by} starts the ${path.split('/')[1]} test`)
    }
  }
  else if (method === 'POST' && /^areas\/\d+\/chime$/.test(path)) {
    const sent = JSON.parse(body || '{}') as { on?: unknown }
    if (typeof sent.on !== 'boolean')
      throw createError({ statusCode: 400, statusMessage: 'On or off?' })
    const by = event.context.user?.name ?? 'the app'
    body = JSON.stringify({ on: sent.on, by })
    // eslint-disable-next-line no-console
    console.info(`[gateway] ${by} turns chime ${sent.on ? 'on' : 'off'} for area ${path.split('/')[1]}`)
  }
  else if (method === 'POST' && path === 'keypad/message') {
    const sent = JSON.parse(body || '{}') as { text?: unknown }
    if (typeof sent.text !== 'string')
      throw createError({ statusCode: 400, statusMessage: 'What message?' })
    const by = event.context.user?.name ?? 'the app'
    body = JSON.stringify({ text: sent.text, by })
    // eslint-disable-next-line no-console
    console.info(`[gateway] ${by} shows a keypad message: ${JSON.stringify(sent.text)}`)
  }
  else if (method === 'POST' && (path === 'clock' || path.endsWith('/reset'))) {
    body = '{}' // the service decides the time (its own clock) and what a reset does
    // eslint-disable-next-line no-console
    console.info(`[gateway] ${event.context.user?.name} ${path === 'clock'
      ? 'sets the panel clock'
      : `resets ${path.split('/').slice(0, 2).join(' ')}`}`)
  }

  let res: Response
  try {
    res = await fetch(`${gatewayUrl.replace(/\/$/, '')}/v1/${path}${query}`, {
      method,
      body,
      headers: { 'Authorization': `Bearer ${gatewayToken}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(120_000), // the whole event log or a full read can take a while
    })
  }
  catch (err) {
    throw createError({ statusCode: 502, statusMessage: `Can't reach texecom-service: ${(err as Error).message}` })
  }
  setResponseStatus(event, res.status)
  setHeader(event, 'Content-Type', 'application/json')
  setHeader(event, 'Cache-Control', 'no-store')
  return res.text()
})
