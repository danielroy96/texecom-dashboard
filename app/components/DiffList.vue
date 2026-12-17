<script setup lang="ts">
// Settings before and after, one box per item ("Zone 9 · Front Door"): what Review changes,
// Settings history and Backup and restore all show. Each box can carry a control before its title
// (a tick), actions after it (Undo, a link to the setting) and a footer (why a send failed).

export interface DiffRow {
  label: string
  /** Its manual reference, shown small. */
  ref?: string
  before: string
  after: string
  /** What a change could do (a risky setting). */
  risk?: string
}

export interface DiffGroup {
  key: string
  title: string
  rows: DiffRow[]
  /** Where the item's settings are. */
  to?: string | { path: string, query?: Record<string, string> }
}

defineProps<{
  groups: DiffGroup[]
  /** Column headings: "Was" and "Now" by default; "On the panel" and "From the file" for a restore. */
  beforeLabel?: string
  afterLabel?: string
}>()
</script>

<template>
  <div class="space-y-3">
    <div v-for="g in groups" :key="g.key" class="overflow-hidden rounded-lg border border-default">
      <div class="flex items-center gap-2 border-b border-default bg-elevated/40 px-4 py-2">
        <slot name="leading" :group="g" />
        <span class="min-w-0 flex-1 truncate font-medium text-highlighted">{{ g.title }}</span>
        <slot name="actions" :group="g" />
      </div>
      <div class="grid grid-cols-3 gap-2 px-4 pt-2 text-xs text-dimmed">
        <span>Setting</span>
        <span>{{ beforeLabel ?? 'Was' }}</span>
        <span>{{ afterLabel ?? 'Now' }}</span>
      </div>
      <dl class="divide-y divide-default">
        <div v-for="r in g.rows" :key="r.label" class="grid grid-cols-3 gap-2 px-4 py-2 text-sm">
          <dt class="text-muted">
            {{ r.label }}
            <span v-if="r.ref" class="block text-xs text-dimmed">{{ r.ref }}</span>
          </dt>
          <dd class="break-words text-muted line-through">
            {{ r.before }}
          </dd>
          <dd class="break-words font-medium text-highlighted">
            {{ r.after }}
          </dd>
          <p v-if="r.risk" class="col-span-3 flex items-start gap-1.5 text-xs text-warning">
            <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-3.5 shrink-0" />
            {{ r.risk }}
          </p>
        </div>
      </dl>
      <slot name="footer" :group="g" />
    </div>
  </div>
</template>
