/**
 * The gateway, passed through: only the requests the app makes (server/utils/gateway.ts), with
 * the gateway token added here. texecom-service does the real checks (writes off, verified
 * fields only, every area disarmed, expected values, codes).
 */
export default defineEventHandler(async (event) => {
  const path = getRouterParam(event, 'path') ?? ''
  const found = findRoute(event.method, path)
  if (!found)
    throw createError({ statusCode: 404, statusMessage: 'No such endpoint' })
  const { route, match } = found

  let body: string | ArrayBuffer | undefined
  let contentType = 'application/json'
  if (route.file) {
    const raw = await readRawBody(event, false)
    body = new Uint8Array(raw ?? []).buffer // a copy, as fetch takes it
    if (body.byteLength > MAX_FILE)
      throw createError({ statusCode: 413, statusMessage: 'That file is too big for a panel backup' })
    contentType = 'application/octet-stream'
    console.info(`[gateway] ${route.file.log(event.context.user?.name ?? 'the app', match)}`) // eslint-disable-line no-console
  }
  else if (route.body) {
    const sent = parseBody(await readRawBody(event))
    const by = event.context.user?.name ?? 'the app'
    body = JSON.stringify(route.body(sent, by, match))
    const line = route.log?.(sent, by, match)
    if (line)
      console.info(`[gateway] ${line}`) // eslint-disable-line no-console
  }

  const { gatewayUrl, gatewayToken } = useRuntimeConfig()
  let res: Response
  try {
    res = await fetch(`${gatewayUrl.replace(/\/$/, '')}/v1/${path}${getRequestURL(event).search}`, {
      method: event.method,
      body,
      headers: { 'Authorization': `Bearer ${gatewayToken}`, 'Content-Type': contentType },
      signal: AbortSignal.timeout(120_000), // the whole event log or a full read can take a while
    })
  }
  catch (err) {
    throw createError({ statusCode: 502, statusMessage: `Can't reach texecom-service: ${(err as Error).message}` })
  }
  // A 401 here would mean the app's sign-in had ended, and send the user back to sign in: it's
  // the gateway token that's wrong, which only the deployment can fix.
  if (res.status === 401)
    throw createError({ statusCode: 502, statusMessage: 'texecom-service doesn\'t accept the app\'s gateway token (NUXT_GATEWAY_TOKEN)' })
  setResponseStatus(event, res.status)
  const type = res.headers.get('Content-Type') ?? ''
  if (res.ok && FILE_TYPES.includes(type)) {
    setHeader(event, 'Content-Type', type)
    setHeader(event, 'Content-Disposition', res.headers.get('Content-Disposition') ?? 'attachment')
    setHeader(event, 'Cache-Control', 'no-store')
    return new Uint8Array(await res.arrayBuffer())
  }
  setHeader(event, 'Content-Type', 'application/json')
  setHeader(event, 'Cache-Control', 'no-store')
  return res.text()
})
