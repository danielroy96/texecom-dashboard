import type { H3Event } from 'h3'
import { gzipSync } from 'node:zlib'

/**
 * The gateway requests the app makes, and what each sends on. Only these go through: the
 * browser is kept to the parts of texecom-service's API the app needs, and each body is cut
 * down to what the service takes, with `by` (who's asking) from this app's sign-in, never the
 * browser's say. texecom-service does the real checks; this is the app's side of its API
 * (texecom-service's README lists every request).
 *
 * Codes and keys are never logged: a run of digits is someone's code.
 */

export type Body = Record<string, unknown>

export interface Route {
  method: 'GET' | 'POST' | 'PATCH'
  path: RegExp
  /** The body to send on (requests with a body only). Throws a 400 for one that's wrong. */
  body?: (sent: Body, by: string, match: RegExpMatchArray) => Body
  /** What the container log says about it, if anything: an audit trail of who did what. */
  log?: (sent: Body, by: string, match: RegExpMatchArray) => string
  /**
   * The body is a file, sent on as it is (at most MAX_FILE bytes) rather than JSON. The service
   * reads it as a backup and never writes it to the panel itself: a restore is a separate request.
   */
  file?: { log: (by: string, match: RegExpMatchArray) => string }
}

/**
 * The header that carries the signed-in user's own Home Assistant access token to the gateway,
 * on every request but a GET. texecom-service (with gateway.home_assistant set) checks it with
 * Home Assistant and takes who asked from it; the gateway token alone can't change the panel.
 */
export const USER_TOKEN_HEADER = 'X-Home-Assistant-Token'

/**
 * The headers for a gateway request: the gateway token always, and the user's own token on
 * anything but a GET. Reads (and the event streams) don't send it, so it goes no further than
 * it must.
 */
export function gatewayHeaders(method: string, gatewayToken: string, userToken: string | undefined, contentType?: string): Record<string, string> {
  const headers: Record<string, string> = { Authorization: `Bearer ${gatewayToken}` }
  if (contentType)
    headers['Content-Type'] = contentType
  if (method !== 'GET' && method !== 'HEAD' && userToken)
    headers[USER_TOKEN_HEADER] = userToken
  return headers
}

/**
 * What a 401 from the gateway means here. `signin_required` is the user's own sign-in, which the
 * gateway checked with Home Assistant and Home Assistant didn't take (signed out, or expired on
 * the way): a 401, so the app goes back to sign in. Any other 401 is the gateway token's fault,
 * which only the deployment can fix: a 502, so the user isn't sent round in circles.
 */
export function gatewayRefusal(status: number, body: string): { statusCode: number, statusMessage: string } | undefined {
  if (status !== 401)
    return undefined
  let code: unknown
  try {
    code = (JSON.parse(body) as { code?: unknown }).code
  }
  catch {
    code = undefined
  }
  return code === 'signin_required'
    ? { statusCode: 401, statusMessage: 'Home Assistant didn\'t accept your sign-in. Sign in again.' }
    : { statusCode: 502, statusMessage: 'texecom-service doesn\'t accept the app\'s gateway token (NUXT_GATEWAY_TOKEN)' }
}

/** The largest file the app sends on: a panel backup (texecom-service takes up to 1 MB). */
export const MAX_FILE = 1 << 20

/** The service's answers that aren't JSON: a backup to download, sent on as they are. */
export const FILE_TYPES = ['application/zip']

/** Answers this long or longer go to the browser gzipped, when it takes gzip. */
export const GZIP_FROM = 1024

/**
 * An answer as it goes to the browser: gzipped when it's long enough to be worth it (the schema
 * is 190 KB, 28 KB gzipped) and the browser takes gzip. Some answers hold codes. Their compressed
 * size could only give one away to someone who can also put text of their own in the same answer,
 * and every request needs the user's sign-in in a header, which another site can't send.
 */
export function encodeAnswer(text: string, acceptEncoding: string | undefined): { body: string | Uint8Array, gzip: boolean } {
  if (text.length < GZIP_FROM || !/\bgzip\b/.test(acceptEncoding ?? ''))
    return { body: text, gzip: false }
  return {
    body: new Uint8Array(gzipSync(text)),
    gzip: true,
  }
}

function bad(statusMessage: string): never {
  throw createError({ statusCode: 400, statusMessage })
}

function outputList(v: unknown): number[] {
  return Array.isArray(v) && v.length > 0 && v.length <= 8 && v.every(n => Number.isInteger(n) && n >= 1 && n <= 8)
    ? v as number[]
    : bad('Which outputs?')
}

function text(v: unknown, why: string): string {
  return typeof v === 'string'
    ? v
    : bad(why)
}

/** User codes by user number, for a restore in parts ("" clears one). */
function userCodes(v: unknown): Record<string, string> {
  return v && typeof v === 'object' && !Array.isArray(v)
    && Object.entries(v).every(([n, code]) => /^\d{1,3}$/.test(n) && typeof code === 'string' && /^(?:\d{4,6})?$/.test(code))
    ? v as Record<string, string>
    : bad('Which codes?')
}

export const ROUTES: Route[] = [
  { method: 'GET', path: /^(?:panel|state|schema|log|display\/screens|alerts|clock|snapshots|chime|outputs|tests|writes)$/ },
  { method: 'GET', path: /^config\/[a-z_]+(?:\/\d+)?$/ },
  { method: 'GET', path: /^snapshots\/\d+\/diff\/\d+$/ },
  // A snapshot as a Wintex account: a zip, with the panel's codes and UDL password in it.
  { method: 'GET', path: /^snapshots\/\d+\/wintex$/ },
  {
    // A Wintex file or a snapshot, compared with the panel: nothing is written.
    method: 'POST',
    path: /^backups\/compare$/,
    file: {
      log: by => `${by} compares a backup with the panel`,
    },
  },
  {
    // Settings put back from a backup: the compare's plan, or the items of it the user ticked.
    method: 'POST',
    path: /^backups\/restore$/,
    body: (s, by) => ({
      plan: Array.isArray(s.plan)
        ? s.plan
        : bad('What to put back?'),
      by,
      confirm_risk: s.confirm_risk === true,
      // The first part's group, for a long plan sent in parts (the service checks its form).
      ...(typeof s.group === 'string' && /^restore-\d+$/.test(s.group)
        ? { group: s.group }
        : {}),
      ...(s.codes_to_come === undefined
        ? {}
        : {
            codes_to_come: userCodes(s.codes_to_come),
          }),
    }),
    log: (s, by) => `${by} puts back ${(s.plan as unknown[]).length === 1
      ? '1 item'
      : `${(s.plan as unknown[]).length} items`} from a backup${s.confirm_risk === true
      ? ' (risk confirmed)'
      : ''}`,
  },
  { method: 'GET', path: /^diagnostics\/(?:devices|zones|wireless|wireless\/history)$/ },
  {
    method: 'PATCH',
    path: /^config\/([a-z_]+)\/(\d+)$/,
    // confirm_risk: the user ticked that they understand a risky setting's change.
    body: (s, by) => ({
      values: s.values,
      expect: s.expect,
      by,
      confirm_risk: s.confirm_risk === true,
    }),
    log: (s, by, m) => `${by} changes ${m[1]} ${m[2]}: ${JSON.stringify(s.values)}${s.confirm_risk === true
      ? ' (risk confirmed)'
      : ''}`,
  },
  {
    // Undo every write of one restore.
    method: 'POST',
    path: /^writes\/undo-group$/,
    body: (s, by) => ({
      group: typeof s.group === 'string' && /^restore-\d+$/.test(s.group)
        ? s.group
        : bad('Which restore?'),
      by,
    }),
    log: (s, by) => `${by} undoes restore ${s.group}`,
  },
  {
    method: 'POST',
    path: /^writes\/(\d+)\/undo$/,
    body: (_, by) => ({ by }),
    log: (_, by, m) => `${by} undoes write ${m[1]}`,
  },
  {
    // Just the key: the gateway's other options (which keypad, UDL or Connect) stay its own.
    method: 'POST',
    path: /^keypad$/,
    body: s => ({
      key: text(s.key, 'Which key?'),
    }),
  },
  {
    method: 'POST',
    path: /^keypad\/message$/,
    body: (s, by) => s.clear === true
      ? { clear: true, by }
      : {
          text: text(s.text, 'What message?'),
          by,
        },
    log: (s, by) => s.clear === true
      ? `${by} clears the keypad message`
      : `${by} shows a keypad message: ${JSON.stringify(s.text)}`,
  },
  {
    method: 'POST',
    path: /^snapshots$/,
    body: () => ({}),
    log: (_, by) => `${by} takes a settings snapshot`,
  },
  {
    // The service decides the time (its own clock), never the browser.
    method: 'POST',
    path: /^clock$/,
    body: () => ({}),
    log: (_, by) => `${by} sets the panel clock`,
  },
  {
    method: 'POST',
    path: /^areas\/(\d+)\/reset$/,
    body: () => ({}),
    log: (_, by, m) => `${by} resets area ${m[1]}`,
  },
  {
    method: 'POST',
    path: /^areas\/(\d+)\/arm$/,
    body: (s, by) => ({
      mode: text(s.mode, 'Which arm?'),
      by,
    }),
    log: (s, by, m) => `${by} arms area ${m[1]} (${s.mode})`,
  },
  {
    method: 'POST',
    path: /^areas\/(\d+)\/disarm$/,
    body: (s, by) => ({
      code: text(s.code, 'Enter a code'),
      by,
    }),
    log: (_, by, m) => `${by} disarms area ${m[1]}`,
  },
  {
    method: 'POST',
    path: /^areas\/(\d+)\/chime$/,
    body: (s, by) => ({
      on: typeof s.on === 'boolean'
        ? s.on
        : bad('On or off?'),
      by,
    }),
    log: (s, by, m) => `${by} turns chime ${s.on ? 'on' : 'off'} for area ${m[1]}`,
  },
  {
    method: 'POST',
    path: /^outputs\/pc\/([1-8])$/,
    body: (s, by) => ({
      on: typeof s.on === 'boolean'
        ? s.on
        : bad('On or off?'),
      by,
    }),
    log: (s, by, m) => `${by} turns PC output ${m[1]} ${s.on ? 'on' : 'off'}`,
  },
  {
    method: 'POST',
    path: /^timers\/([1-4])$/,
    body: (s, by) => ({
      on: typeof s.on === 'boolean'
        ? s.on
        : bad('On or off?'),
      by,
    }),
    log: (s, by, m) => `${by} turns control timer ${m[1]} ${s.on ? 'on' : 'off'}`,
  },
  {
    method: 'POST',
    path: /^zones\/(\d+)\/(omit|reinstate)$/,
    body: (s, by) => ({
      code: text(s.code, 'Enter a code'),
      by,
    }),
    log: (_, by, m) => `${by} ${m[2] === 'omit'
      ? 'omits'
      : 'reinstates'} zone ${m[1]}`,
  },
  {
    // The panel's own tests, with the panel's test command: no code. The output tests take the
    // outputs to switch on.
    method: 'POST',
    path: /^tests\/([a-z_]+)\/start$/,
    body: (s, by) => ({
      seconds: typeof s.seconds === 'number'
        ? s.seconds
        : undefined,
      outputs: s.outputs === undefined
        ? undefined
        : outputList(s.outputs),
      by,
    }),
    log: (s, by, m) => {
      const what = m[1]!.replace('_', ' ')
      if (Array.isArray(s.outputs)) {
        return `${by} starts the ${what} test (${s.outputs.length === 1
          ? 'output'
          : 'outputs'} ${s.outputs.join(', ')})`
      }
      return `${by} starts the ${what} test`
    },
  },
  {
    method: 'POST',
    path: /^tests\/stop$/,
    body: (_, by) => ({ by }),
    log: (_, by) => `${by} stops the running test`,
  },
  {
    // A user's new code (or "" to clear it) and the code of whoever's allowed to set it.
    method: 'POST',
    path: /^users\/(\d+)\/code$/,
    body: (s, by) => ({
      code: text(s.code, 'Enter the codes'),
      authority: text(s.authority, 'Enter the codes'),
      by,
    }),
    log: (s, by, m) => `${by} ${s.code ? 'sets' : 'clears'} the code of user ${m[1]}`,
  },
]

/** The route for a request, and what its path matched; undefined when the app doesn't make it. */
export function findRoute(method: string, path: string): { route: Route, match: RegExpMatchArray } | undefined {
  for (const route of ROUTES) {
    const match = route.method === method
      ? path.match(route.path)
      : null
    if (match)
      return { route, match }
  }
  return undefined
}

/** A request body as an object; a 400 for anything that isn't a JSON object. */
export function parseBody(raw: string | undefined): Body {
  if (!raw)
    return {}
  let v: unknown
  try {
    v = JSON.parse(raw)
  }
  catch {
    bad('The request body isn\'t JSON')
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v))
    bad('The request body must be a JSON object')
  return v as Body
}

/**
 * Passes one of the gateway's server-sent event streams (`path` under /v1/) through, closing it
 * when the browser goes. A 401 from the gateway is the gateway token's fault, not the user's
 * sign-in, so it's a 502 here.
 */
export async function gatewayStream(event: H3Event, path: string, what: string) {
  const { gatewayUrl, gatewayToken } = useRuntimeConfig()
  const upstream = new AbortController()
  event.node.req.on('close', () => upstream.abort())
  let res: Response
  try {
    res = await fetch(`${gatewayUrl.replace(/\/$/, '')}/v1/${path}`, {
      headers: gatewayHeaders('GET', gatewayToken, undefined),
      signal: upstream.signal,
    })
  }
  catch (err) {
    throw createError({ statusCode: 502, statusMessage: `Can't reach texecom-service: ${(err as Error).message}` })
  }
  if (!res.ok || !res.body) {
    throw createError({
      statusCode: res.status === 401
        ? 502
        : res.status,
      statusMessage: `texecom-service refused the ${what} (${res.status})`,
    })
  }
  setHeader(event, 'Content-Type', 'text/event-stream')
  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'X-Accel-Buffering', 'no')
  return sendStream(event, res.body)
}
