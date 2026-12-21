import type { LogPage } from './types'

/**
 * A direct panel read ignores archive dates and cursors. Never present it as
 * a filtered result or append it to an archive if the service changed mode.
 */
export function checkedLogPage(page: LogPage, key: string, dates: { from: string, to: string }, archiveRequired: boolean) {
  if (page.log !== key)
    throw new Error('The service returned a different log. Read the log again.')
  if (!page.archive && (dates.from || dates.to))
    throw new Error('The archive is unavailable. Clear the date range to read the panel log.')
  if (!page.archive && archiveRequired)
    throw new Error('The archive is unavailable. Read the log again.')
  return page.ordered
    ? page
    : {
        ...page,
        entries: [...page.entries].sort((a, b) => b.panel_time.localeCompare(a.panel_time)),
      }
}
