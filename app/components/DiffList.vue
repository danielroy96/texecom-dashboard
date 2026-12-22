<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { FieldValue } from '~/utils/types'

// Settings before and after, one box per item ("Zone 9 · Front Door"): what Review changes,
// Settings history and Backup and restore all show. Each box can carry a control before its title
// (a tick), actions after it (Undo, a link to the setting) and a footer (why a send failed).

export interface DiffRow {
  key?: string
  label: string
  to?: DiffGroup['to']
  /** Its manual reference, shown small. */
  ref?: string
  before: string
  after: string
  /** A code or password's values, shown only when asked (SecretValue). `before` and `after` never hold them. */
  secret?: { before: FieldValue | undefined, after: FieldValue | undefined }
  /** What a change could do (a risky setting). */
  risk?: string
  /** Why this difference is excluded from a restore. */
  note?: string
}

export interface DiffGroup {
  key: string
  /** An optional in-page destination for jumping within a long review. */
  target?: string
  title: string
  rows: DiffRow[]
  /** Where the item's settings are. */
  to?: string | { path: string, query?: Record<string, string> }
}

const props = defineProps<{
  groups: DiffGroup[]
  /** Column headings: "Was" and "Now" by default; "On the panel" and "From the file" for a restore. */
  beforeLabel?: string
  afterLabel?: string
}>()

const third = {
  class: { th: 'w-1/3' },
}
const columns = computed<TableColumn<DiffRow>[]>(() => [
  { id: 'label', header: 'Setting', meta: third },
  { id: 'before', header: props.beforeLabel ?? 'Was', meta: third },
  { id: 'after', header: props.afterLabel ?? 'Now', meta: third },
])

/** A risky setting's note shows under its row, the table's full width (rows are keyed by index). */
function expanded(rows: DiffRow[]): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  rows.forEach((r, i) => {
    if (r.risk || r.note)
      out[String(i)] = true
  })
  return out
}

const ui = {
  // Below 22rem keep the setting and its reference above two labelled
  // values. A third narrow column would split ordinary names across lines.
  base: 'table-fixed @max-[22rem]/diff:block',
  thead: '@max-[22rem]/diff:sr-only',
  tr: '@max-[22rem]/diff:grid @max-[22rem]/diff:grid-cols-2',
  // A note's row sits with the row it belongs to: no line or gap between them.
  tbody: '@max-[22rem]/diff:block [&>tr[data-expanded=true]]:border-b-0 [&>tr[data-expanded=true]+tr>td]:pt-0',
  th: 'whitespace-normal px-2 @sm/diff:px-4 pt-2 pb-1 text-xs font-normal text-dimmed',
  td: [
    'px-2 @sm/diff:px-4 py-2 @max-xs/diff:text-xs align-top whitespace-normal wrap-anywhere',
    '@max-[22rem]/diff:first:col-span-2 @max-[22rem]/diff:not-first:pt-0 @max-[22rem]/diff:first:not-only:pb-1',
  ],
}
</script>

<template>
  <div class="space-y-3">
    <div
      v-for="g in groups" :id="g.target" :key="g.key"
      :role="g.target ? 'group' : undefined"
      :aria-label="g.target ? g.title : undefined" :tabindex="g.target ? -1 : undefined"
      class="@container/diff scroll-mt-3 overflow-hidden rounded-lg border border-default focus-visible:outline-2 focus-visible:outline-primary"
    >
      <div class="flex flex-wrap items-center gap-2 border-b border-default bg-elevated/40 px-2 py-2 sm:px-4">
        <slot name="leading" :group="g" />
        <slot name="title" :group="g">
          <span class="min-w-0 flex-auto font-medium wrap-anywhere text-highlighted @max-xs/diff:text-sm">{{ g.title }}</span>
        </slot>
        <div v-if="$slots.actions" class="ms-auto flex flex-wrap items-center justify-end gap-1">
          <slot name="actions" :group="g" />
        </div>
      </div>
      <UTable :data="g.rows" :columns="columns" :expanded="expanded(g.rows)" :ui="ui">
        <template #label-cell="{ row: { original: r } }">
          <div :class="{ '@max-[22rem]/diff:flex items-start justify-between gap-3': $slots['setting-actions'] }">
            <div class="min-w-0">
              <span class="@max-[22rem]/diff:font-medium @max-[22rem]/diff:text-highlighted">
                <slot name="setting" :row="r" :group="g">
                  {{ r.label }}
                </slot>
              </span>
              <span v-if="r.ref" class="block text-xs text-dimmed @max-[22rem]/diff:ms-1.5 @max-[22rem]/diff:inline">{{ r.ref }}</span>
            </div>
            <slot name="setting-actions" :row="r" :group="g" />
          </div>
        </template>
        <template #before-cell="{ row: { original: r } }">
          <span aria-hidden="true" class="hidden text-xs text-dimmed @max-[22rem]/diff:block">{{ beforeLabel ?? 'Was' }}</span>
          <SecretValue v-if="r.secret" :value="r.secret.before" :label="`${r.label}, ${(beforeLabel ?? 'Was').toLowerCase()}`" />
          <span v-else class="whitespace-pre-wrap line-through">{{ r.before }}</span>
        </template>
        <template #after-cell="{ row: { original: r } }">
          <span aria-hidden="true" class="hidden text-xs text-dimmed @max-[22rem]/diff:block">{{ afterLabel ?? 'Now' }}</span>
          <SecretValue v-if="r.secret" :value="r.secret.after" :label="`${r.label}, ${(afterLabel ?? 'Now').toLowerCase()}`" class="font-medium text-highlighted" />
          <span v-else class="font-medium whitespace-pre-wrap text-highlighted">{{ r.after }}</span>
        </template>
        <template #expanded="{ row: { original: r } }">
          <p v-if="r.note" class="flex items-start gap-1.5 text-xs text-muted">
            <UIcon name="i-lucide-lock" class="mt-0.5 size-3.5 shrink-0" />
            {{ r.note }}
          </p>
          <p v-if="r.risk" class="flex items-start gap-1.5 text-xs text-warning">
            <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-3.5 shrink-0" />
            {{ r.risk }}
          </p>
        </template>
      </UTable>
      <slot name="footer" :group="g" />
    </div>
  </div>
</template>
