import type { WriteEntry } from '~/utils/types'

/**
 * Both restore and history review actual journal writes, newest first.
 * One settings item can take several writes and stop partway through.
 */
export function useWriteHistory() {
  const { api } = useApi()

  async function readWrites() {
    return (await api<{ writes: WriteEntry[] | null }>('writes')).writes ?? []
  }

  async function undoWrites(target: string | number) {
    if (typeof target === 'string') {
      const res = await api<{ undone: number[] }>('writes/undo-group', {
        method: 'POST',
        body: { group: target },
      })
      return res.undone.length
    }
    await api(`writes/${target}/undo`, { method: 'POST', body: {} })
    return 1
  }

  return { readWrites, undoWrites }
}
