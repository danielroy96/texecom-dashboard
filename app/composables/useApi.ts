import type { NitroFetchOptions } from 'nitropack'

export class ApiError extends Error {
  constructor(public status: number, message: string, public data: Record<string, unknown> = {}) {
    super(message)
  }
}

/** Calls the gateway through the app's server, signed in as the current Home Assistant user. */
export function useApi() {
  const { token } = useAuth()

  async function api<T>(path: string, options: NitroFetchOptions<string> = {}): Promise<T> {
    try {
      return await $fetch<T>(`/api/gw/${path}`, {
        ...options,
        headers: { Authorization: `Bearer ${await token()}` },
      } as NitroFetchOptions<string>) as T
    }
    catch (err) {
      const e = err as { statusCode?: number, data?: Record<string, unknown>, statusMessage?: string, message: string }
      const data = e.data ?? {}
      throw new ApiError(e.statusCode ?? 0, String(data.error ?? data.statusMessage ?? e.statusMessage ?? e.message), data)
    }
  }

  return { api }
}
