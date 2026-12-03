/** Who's signed in (the auth middleware has already checked). */
export default defineEventHandler(event => event.context.user)
