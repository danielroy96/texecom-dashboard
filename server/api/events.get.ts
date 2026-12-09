/** The gateway's live event stream (server-sent events), passed through. */
export default defineEventHandler(event => gatewayStream(event, 'events', 'event stream'))
