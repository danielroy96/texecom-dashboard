import type { HaUser } from '../utils/ha'

declare module 'h3' {
  interface H3EventContext {
    user?: HaUser
  }
}

/**
 * Every /api call needs a Home Assistant admin's access token: the browser signs in to HA (as
 * the dashboard does) and sends the token; we ask HA whose it is. Only then does the request
 * go on to the gateway, with the gateway's own token, which never reaches the browser.
 */
export default defineEventHandler(async (event) => {
  if (!event.path.startsWith('/api/'))
    return
  if (import.meta.dev && useRuntimeConfig().devSkipAuth) {
    event.context.user = { name: 'Developer', admin: true }
    return
  }
  const token = getHeader(event, 'authorization')?.replace(/^Bearer /, '')
  if (!token)
    throw createError({ statusCode: 401, statusMessage: 'Sign in with Home Assistant' })
  let user: HaUser | null
  try {
    user = await haUser(token)
  }
  catch (err) {
    throw createError({ statusCode: 503, statusMessage: `Couldn't check your sign-in: ${(err as Error).message}` })
  }
  if (!user)
    throw createError({ statusCode: 401, statusMessage: 'Home Assistant didn\'t accept your sign-in' })
  if (!user.admin)
    throw createError({ statusCode: 403, statusMessage: 'The alarm settings need a Home Assistant admin account' })
  event.context.user = user
})
