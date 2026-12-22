import type { Auth, AuthData } from 'home-assistant-js-websocket'
import { ERR_CANNOT_CONNECT, ERR_INVALID_AUTH, ERR_INVALID_AUTH_CALLBACK, ERR_INVALID_HTTPS_TO_HTTP, getAuth } from 'home-assistant-js-websocket'

// Signing in works as in the dashboard: Home Assistant's own OAuth flow, with this app's URL
// as the client ID, and the tokens kept in this browser's localStorage. The app's server
// checks each request's token with Home Assistant (server/middleware/auth.ts).

export type AuthStatus = 'idle' | 'signed-out' | 'checking' | 'ready' | 'forbidden' | 'error'

const TOKENS_KEY = 'texecom-dashboard.ha-tokens'

const status = ref<AuthStatus>('idle')
const error = ref<string | null>(null)
const user = ref<{ name: string, admin: boolean } | null>(null)
let auth: Auth | null = null
let started = false

function loadTokens(): Promise<AuthData | null> {
  try {
    const raw = localStorage.getItem(TOKENS_KEY)
    return Promise.resolve(raw
      ? JSON.parse(raw) as AuthData
      : null)
  }
  catch {
    return Promise.resolve(null)
  }
}

function saveTokens(data: AuthData | null) {
  try {
    if (data)
      localStorage.setItem(TOKENS_KEY, JSON.stringify(data))
    else
      localStorage.removeItem(TOKENS_KEY)
  }
  catch {
    // Private mode or blocked storage: the user just signs in again next time.
  }
}

function hassUrl() {
  return useRuntimeConfig().public.haUrl.replace(/\/$/, '')
}

function describe(err: unknown) {
  if (err === ERR_INVALID_AUTH)
    return 'Home Assistant didn\'t accept the sign-in. Try again.'
  if (err === ERR_CANNOT_CONNECT)
    return `Can't reach Home Assistant at ${hassUrl()}.`
  if (err === ERR_INVALID_HTTPS_TO_HTTP)
    return 'This page is HTTPS, so Home Assistant must be too.'
  if (err === ERR_INVALID_AUTH_CALLBACK)
    return 'The sign-in didn\'t finish. Try again.'
  return err instanceof Error
    ? err.message
    : `Sign-in error ${String(err)}`
}

/**
 * Re-encode the OAuth callback's query before the library reads it.
 *
 * Home Assistant sends `state` back with its base64 "=" padding as a bare "=". The library
 * (home-assistant-js-websocket 9.9.0, parseQuery) splits each "key=value" on every "=", drops
 * the padding, and then rejects the callback (ERR_INVALID_AUTH_CALLBACK) because the state no
 * longer matches the one it stored. Whether a state is padded depends on the app's URL length:
 * this app's is, the dashboard's isn't. Percent-encoding the values keeps the "=" intact.
 */
function fixCallbackQuery() {
  const params = new URLSearchParams(location.search)
  const query = [...params].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
  history.replaceState(null, '', `${location.pathname}?${query}`)
}

/**
 * Refresh this long before an access token runs out: texecom-service checks its expiry against
 * its own clock before every change, so one about to run out would be refused on the way.
 */
const REFRESH_EARLY_MS = 60_000

/** A current access token, refreshed when it has expired or is about to. */
async function token(): Promise<string> {
  if (import.meta.dev && !auth)
    return 'dev' // the dev server may skip the check (NUXT_DEV_SKIP_AUTH)
  if (!auth)
    throw new Error('Not signed in')
  if (auth.expired || auth.data.expires - Date.now() < REFRESH_EARLY_MS)
    await auth.refreshAccessToken()
  return auth.accessToken
}

/**
 * This sign-in, for reading Home Assistant's own history (useHomeAssistant). null in development
 * with the check skipped: there's no Home Assistant then.
 */
export function homeAssistantAuth() {
  return auth
}

async function check() {
  status.value = 'checking'
  try {
    user.value = await $fetch('/api/me', {
      headers: { Authorization: `Bearer ${await token()}` },
    })
    status.value = 'ready'
  }
  catch (err) {
    const code = (err as { statusCode?: number }).statusCode
    if (code === 403) {
      status.value = 'forbidden'
    }
    else if (code === 401) {
      saveTokens(null)
      auth = null
      status.value = 'signed-out'
    }
    else {
      error.value = (err as { statusMessage?: string }).statusMessage ?? describe(err)
      status.value = 'error'
    }
  }
}

async function start() {
  if (started)
    return
  started = true
  const callback = new URLSearchParams(location.search).has('auth_callback')
  if (callback)
    fixCallbackQuery()
  if (callback || await loadTokens()) {
    try {
      auth = await getAuth({
        hassUrl: hassUrl(),
        saveTokens,
        loadTokens,
      })
    }
    catch (err) {
      error.value = describe(err)
      status.value = 'error'
      return
    }
    finally {
      // The code is single-use: drop it from the address bar whether it worked or not, so a
      // reload or another "Sign in" click starts afresh instead of replaying it.
      if (callback)
        history.replaceState(null, '', location.pathname)
    }
  }
  else if (!import.meta.dev) {
    status.value = 'signed-out'
    return
  }
  await check()
}

async function signIn() {
  error.value = null
  try {
    // With no stored tokens, getAuth sends the browser to Home Assistant's sign-in page.
    auth = await getAuth({
      hassUrl: hassUrl(),
      saveTokens,
      loadTokens,
    })
    await check()
  }
  catch (err) {
    error.value = describe(err)
    status.value = 'error'
  }
}

/**
 * The server stopped accepting this sign-in (a 401): the tokens were revoked in Home Assistant,
 * or the refresh token expired. Back to the sign-in screen, saying why.
 */
function expired() {
  if (status.value !== 'ready')
    return
  auth = null
  saveTokens(null)
  user.value = null
  error.value = 'Your sign-in has ended. Sign in again.'
  status.value = 'signed-out'
}

async function signOut() {
  try {
    await auth?.revoke()
  }
  catch {
    // Revoking is best effort; the local tokens go either way.
  }
  auth = null
  saveTokens(null)
  user.value = null
  error.value = null
  status.value = 'signed-out'
}

export function useAuth() {
  return {
    status,
    error,
    user,
    hassUrl: hassUrl(),
    start,
    signIn,
    signOut,
    expired,
    token,
  }
}
