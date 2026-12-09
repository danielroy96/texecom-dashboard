import { createHash } from 'node:crypto'

/**
 * A Content Security Policy for the page. It holds Home Assistant tokens in localStorage, so an
 * injected script would be an HA admin: scripts run only from this app, plus the page's own
 * inline ones, each allowed by its hash (worked out from the page as served, so a new Nuxt
 * version's inline scripts are covered without a change here). Connections go only to this app
 * and Home Assistant (for signing in), and nothing may frame the page (the keypad and Set
 * buttons mustn't be clickjacked).
 *
 * Not in `npm run dev`: Vite's dev server injects scripts of its own.
 */
export default defineNitroPlugin((nitro) => {
  if (import.meta.dev)
    return
  nitro.hooks.hook('render:response', (response) => {
    if (typeof response.body !== 'string')
      return
    response.headers ??= {}
    response.headers['content-security-policy'] = policy(response.body, useRuntimeConfig().public.haUrl)
  })
})

/** The policy for a page whose HTML is `html`, signing in with Home Assistant at `haUrl`. */
export function policy(html: string, haUrl: string): string {
  const hashes: string[] = []
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const [, attrs, body] = m
    if (/\bsrc\s*=/i.test(attrs!) || /type\s*=\s*["']?application\/json/i.test(attrs!) || !body!.trim())
      continue
    hashes.push(`'sha256-${createHash('sha256').update(body!).digest('base64')}'`)
  }
  let ha = ''
  try {
    const u = new URL(haUrl)
    ha = ` ${u.origin} ${u.origin.replace(/^http/, 'ws')}`
  }
  catch {}
  return [
    `default-src 'self'`,
    `script-src 'self'${hashes.map(h => ` ${h}`).join('')}`,
    `style-src 'self' 'unsafe-inline'`, // Vue's style bindings and Nuxt UI's theme
    `img-src 'self' data:`,
    `font-src 'self' data:`,
    `connect-src 'self'${ha}`,
    `frame-ancestors 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `object-src 'none'`,
  ].join('; ')
}
