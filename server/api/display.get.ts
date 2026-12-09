/**
 * What a keypad shows (?screen=, the app's own by default), as server-sent events, passed
 * through from the gateway. The gateway only reads the panel while at least one of these
 * streams is open.
 */
export default defineEventHandler((event) => {
  const screen = String(getQuery(event).screen ?? 'app')
  if (!/^[a-z0-9]{1,16}$/.test(screen))
    throw createError({ statusCode: 400, statusMessage: 'Which keypad?' })
  return gatewayStream(event, `display/stream?screen=${screen}`, 'keypad stream')
})
