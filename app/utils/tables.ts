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
