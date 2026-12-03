/**
 * The gateway, passed through: only the requests the app makes, with the gateway token added
 * here. texecom-service does the real checks (writes off, verified fields only, every area
 * disarmed, expected values); this keeps the browser to the parts of the API the app needs.
 */
const ALLOWED: Array<[string, RegExp]> = [
  ['GET', /^(panel|state|schema|log)$/],
  ['GET', /^config\/[a-z_]+(?:\/\d+)?$/],
  ['PATCH', /^config\/[a-z_]+\/\d+$/],
  ['POST', /^raw\/read$/],
]

export default defineEventHandler(async (event) => {
  const path = getRouterParam(event, 'path') ?? ''
  const method = event.method
  if (!ALLOWED.some(([m, re]) => m === method && re.test(path)))
    throw createError({ statusCode: 404, statusMessage: 'No such endpoint' })

  const { gatewayUrl, gatewayToken } = useRuntimeConfig()
  const query = getRequestURL(event).search
  const body = method === 'GET'
    ? undefined
    : await readRawBody(event)
  if (method === 'PATCH') // an audit trail of who changed what, in the container log
    // eslint-disable-next-line no-console
    console.info(`[gateway] ${event.context.user?.name} changes ${path}: ${body}`)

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
