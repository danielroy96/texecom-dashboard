import type { Auth, AuthData } from 'home-assistant-js-websocket'
import { ERR_CANNOT_CONNECT, ERR_INVALID_AUTH, ERR_INVALID_HTTPS_TO_HTTP, getAuth } from 'home-assistant-js-websocket'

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
  return err instanceof Error
    ? err.message
    : String(err)
}

/** A current access token, refreshed when it has expired. */
async function token(): Promise<string> {
  if (import.meta.dev && !auth)
    return 'dev' // the dev server may skip the check (NUXT_DEV_SKIP_AUTH)
  if (!auth)
    throw new Error('Not signed in')
  if (auth.expired)
    await auth.refreshAccessToken()
  return auth.accessToken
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
  if (callback || await loadTokens()) {
    try {
      auth = await getAuth({
        hassUrl: hassUrl(),
        saveTokens,
        loadTokens,
      })
      if (callback) // drop the OAuth code from the address bar
        history.replaceState(null, '', location.pathname)
    }
    catch (err) {
      error.value = describe(err)
      status.value = 'error'
      return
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
    token,
  }
}
