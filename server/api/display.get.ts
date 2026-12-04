/**
 * What a keypad shows (?screen=, the app's own by default), as server-sent events, passed
 * through from the gateway. The gateway only reads the panel while at least one of these
 * streams is open.
 */
export default defineEventHandler(async (event) => {
  const screen = String(getQuery(event).screen ?? 'app')
  if (!/^[a-z0-9]{1,16}$/.test(screen))
    throw createError({ statusCode: 400, statusMessage: 'Which keypad?' })
  const { gatewayUrl, gatewayToken } = useRuntimeConfig()
  const upstream = new AbortController()
  event.node.req.on('close', () => upstream.abort())
  let res: Response
  try {
    res = await fetch(`${gatewayUrl.replace(/\/$/, '')}/v1/display/stream?screen=${screen}`, {
      headers: { Authorization: `Bearer ${gatewayToken}` },
      signal: upstream.signal,
    })
  }
  catch (err) {
    throw createError({ statusCode: 502, statusMessage: `Can't reach texecom-service: ${(err as Error).message}` })
  }
  if (!res.ok || !res.body)
    throw createError({ statusCode: res.status, statusMessage: 'The gateway refused the keypad stream' })
  setHeader(event, 'Content-Type', 'text/event-stream')
  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'X-Accel-Buffering', 'no')
  return sendStream(event, res.body)
})
