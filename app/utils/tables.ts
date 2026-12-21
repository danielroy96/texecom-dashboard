import type { TableColumn } from '@nuxt/ui'
import type { Row } from '@tanstack/vue-table'
import { getGroupedRowModel } from '@tanstack/vue-table'

// Both output tables keep banks open across refreshes. UTable also gives
// each expanded row a detail slot, which would add a second row divider.
// Only expand the banks and hide their unused detail rows.
export function outputBankOptions<T>() {
  return {
    groupingOptions: {
      getGroupedRowModel: getGroupedRowModel<T>(),
      groupedColumnMode: 'remove' as const,
    },
    expandedOptions: {
      autoResetExpanded: false,
      getIsRowExpanded: (row: Row<T>) => row.getIsGrouped(),
    },
    bankTableBody: '[&>tr[data-expanded=true]+tr]:hidden',
  }
}

// Long lists scroll under their headings. On short screens leave enough space
// to read a row and let the page scroll past any notices above the table.
export const listTableCardUI = {
  root: 'flex flex-col has-[tbody>tr:nth-child(3)]:min-h-52 not-has-[tbody>tr:nth-child(3)]:shrink-0',
  body: 'flex min-h-0 flex-col p-0 sm:p-0',
}

// Nuxt UI pins the same columns even when the entire table fits.
export function updatePinnedDivider(event: Event) {
  const viewport = event.currentTarget as HTMLElement
  viewport.toggleAttribute('data-scrolled-x', viewport.scrollLeft > 0)
}

// Full-width readings inside a padded card. Keep the first and last columns aligned
// with the heading and leave the keyboard focus ring inside the scrolling viewport.
const cell = 'p-2 first:ps-4 last:pe-4 sm:first:ps-6 sm:last:pe-6'
export const cardTableUI = {
  root: 'table-scroll -mx-4 sm:-mx-6 focus-visible:-outline-offset-2',
  th: `${cell} whitespace-nowrap`,
  td: `${cell} whitespace-normal empty:p-0`,
}

/** Both layouts use the column's own label and initial sort direction. */
export function readingSortOptions<T>(columns: TableColumn<T>[]) {
  return columns.flatMap(column =>
    column.enableSorting && column.id && typeof column.header === 'string'
      ? [
          { value: column.id, label: column.header, desc: column.sortDescFirst ?? false },
        ]
      : [])
}
