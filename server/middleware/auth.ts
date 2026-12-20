import type { HaUser } from '../utils/ha'

declare module 'h3' {
  interface H3EventContext {
    user?: HaUser
    /**
     * The user's own Home Assistant access token, passed on to the gateway with every change
     * (texecom-service checks it with Home Assistant itself). Never logged.
     */
    haToken?: string
  }
}

/**
 * Every /api call needs a Home Assistant admin's access token: the browser signs in to HA (as
 * the dashboard does) and sends the token; we ask HA whose it is. Only then does the request
 * go on to the gateway, with the gateway's own token, which never reaches the browser, and for
 * a change the user's token too: the gateway asks HA again itself, so this server's word (and
 * the gateway token) isn't enough to change the panel.
 */
export default defineEventHandler(async (event) => {
  // Nuxt Icon's endpoint serves the app's own icon set (nothing of the panel's), and the sign-in
  // page needs icons before anyone's signed in.
  if (!event.path.startsWith('/api/') || event.path.startsWith('/api/_nuxt_icon/'))
    return
  if (import.meta.dev && useRuntimeConfig().devSkipAuth) {
    event.context.user = { id: 'dev', name: 'Developer', admin: true }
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
    throw createError({ statusCode: 403, statusMessage: `${user.name} isn't a Home Assistant admin. Sign in with an admin account.` })
  if (!allowed(user))
    throw createError({ statusCode: 403, statusMessage: `${user.name} isn't one of the Home Assistant users allowed to use the alarm app (NUXT_ALLOWED_USERS).` })
  event.context.user = user
  event.context.haToken = token
})
