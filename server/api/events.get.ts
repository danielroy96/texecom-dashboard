/** The gateway's live event stream (server-sent events), passed through. */
export default defineEventHandler(event => gatewayStream(event, 'events?status=1', 'event stream'))
