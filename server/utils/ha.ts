import { createHash } from 'node:crypto'

export interface HaUser {
  name: string
  admin: boolean
}

// Checked sign-ins, by a hash of the access token. HA's access tokens live 30 minutes, so a
// few minutes of caching means one check per page load at most, and a revoked user is locked
// out soon after.
const CACHE_MS = 5 * 60_000
const cache = new Map<string, { user: HaUser | null, until: number }>()

function key(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

/**
 * Who a Home Assistant access token belongs to, asked of Home Assistant over its websocket API
 * (`auth/current_user` is the only place it says whether a user is an admin). Null if HA
 * rejects the token.
 */
export async function haUser(token: string): Promise<HaUser | null> {
  const k = key(token)
  const hit = cache.get(k)
  if (hit && hit.until > Date.now())
    return hit.user
  const user = await askHa(token)
  cache.set(k, { user, until: Date.now() + CACHE_MS })
  if (cache.size > 500) {
    for (const [ck, v] of cache) {
      if (v.until < Date.now())
        cache.delete(ck)
    }
  }
  return user
}

function askHa(token: string): Promise<HaUser | null> {
  const base = useRuntimeConfig().haInternalUrl.replace(/\/$/, '').replace(/^http/, 'ws')
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${base}/api/websocket`)
    let timer: ReturnType<typeof setTimeout> | undefined
    const done = (fn: () => void) => {
      clearTimeout(timer)
      ws.close()
      fn()
    }
    timer = setTimeout(() => done(() => reject(new Error('Home Assistant didn\'t answer'))), 5000)
    ws.onerror = () => done(() => reject(new Error('can\'t reach Home Assistant')))
    ws.onmessage = (msg) => {
      const data = JSON.parse(String(msg.data)) as { type: string, id?: number, success?: boolean, result?: { name: string, is_admin: boolean } }
      if (data.type === 'auth_required') {
        ws.send(JSON.stringify({ type: 'auth', access_token: token }))
      }
      else if (data.type === 'auth_invalid') {
        done(() => resolve(null))
      }
      else if (data.type === 'auth_ok') {
        ws.send(JSON.stringify({ id: 1, type: 'auth/current_user' }))
      }
      else if (data.type === 'result' && data.id === 1) {
        done(() => resolve(data.success && data.result
          ? { name: data.result.name, admin: data.result.is_admin }
          : null))
      }
    }
  })
}
