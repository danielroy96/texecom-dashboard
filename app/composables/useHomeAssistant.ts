import type { Connection } from 'home-assistant-js-websocket'
import type { HistoryState, PowerMeasurement, Statistic } from '~/utils/homeAssistant'
import { useQuery } from '@pinia/colada'
import { createConnection, ERR_CANNOT_CONNECT, ERR_INVALID_AUTH } from 'home-assistant-js-websocket'
import { homeAssistantAuth } from './useAuth'

// Home Assistant's own record of the panel's entities, for the day timeline and the power graph.
// The browser asks it directly, with the sign-in this app already has, over one WebSocket that
// opens when something asks and closes a minute after the last question. Only reads.

const IDLE_MS = 60_000
const ANSWER_MS = 20_000

let link: Promise<Connection> | null = null
let idle: ReturnType<typeof setTimeout> | undefined
let watching = false

function close() {
  clearTimeout(idle)
  void link?.then(c => c.close()).catch(() => {})
  link = null
}

async function ask<T>(message: { type: string, [key: string]: unknown }): Promise<T> {
  const auth = homeAssistantAuth()
  if (!auth)
    throw new Error('Sign in with Home Assistant to see its history.')
  if (!watching) {
    watching = true
    const { status } = useAuth()
    effectScope(true).run(() => watch(status, s => s === 'signed-out' && close(), { flush: 'sync' }))
  }
  clearTimeout(idle)
  const opening = link ??= createConnection({ auth, setupRetry: 0, connectTimeout: ANSWER_MS })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const connection = await opening
    return await Promise.race([
      connection.sendMessagePromise<T>(message),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Home Assistant didn’t answer in time.')), ANSWER_MS)
      }),
    ])
  }
  catch (err) {
    if (link === opening)
      close() // start afresh next time
    if (err === ERR_CANNOT_CONNECT || err === ERR_INVALID_AUTH)
      throw new Error('Can’t connect to Home Assistant’s history.')
    const said = (err as { message?: unknown } | null)?.message
    throw new Error(typeof said === 'string'
      ? said
      : 'Home Assistant couldn’t answer.')
  }
  finally {
    clearTimeout(timer)
    clearTimeout(idle)
    idle = setTimeout(close, IDLE_MS)
  }
}

/** Which entity is which: the service's unique IDs (without "texecom_") to entity IDs. */
export function useAlarmEntities() {
  const available = !!homeAssistantAuth()
  const query = useQuery(() => ({
    enabled: available,
    key: [CONFIG_KEY, 'ha', 'entities'],
    query: async () => alarmEntities(await ask<RegistryEntry[]>({ type: 'config/entity_registry/list' })),
    staleTime: 10 * 60_000,
  }))
  return { ...query, available }
}

export function useHomeAssistant() {
  return {
    /** Every state an entity had between two times (ms), and what it was at the first. */
    history: (entities: string[], from: number, to: number) => ask<Record<string, HistoryState[]>>({
      type: 'history/history_during_period',
      start_time: new Date(from).toISOString(),
      end_time: new Date(to).toISOString(),
      entity_ids: entities,
      minimal_response: true,
      no_attributes: true,
    }),
    /** The averages, lows and highs Home Assistant keeps long after the detail has gone. */
    statistics: (entities: string[], from: number, to: number, period: '5minute' | 'hour' | 'day', measurement: PowerMeasurement) => ask<Record<string, Statistic[]>>({
      type: 'recorder/statistics_during_period',
      start_time: new Date(from).toISOString(),
      end_time: new Date(to).toISOString(),
      statistic_ids: entities,
      period,
      // Match the live diagnostics even if Home Assistant displays a different unit.
      units: measurement === 'current'
        ? { electric_current: 'mA' }
        : { voltage: 'V' },
      types: ['mean', 'min', 'max'],
    }),
  }
}
