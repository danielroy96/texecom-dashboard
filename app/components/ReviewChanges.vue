<script setup lang="ts">
import type { DiffGroup } from './DiffList.vue'
import type { Change } from '~/composables/useChanges'
import { useElementVisibility } from '@vueuse/core'

// Every staged change, before and after, then one button to send them all to the panel.

const open = defineModel<boolean>('open', { default: false })
const { changes, count, discard, send, risky, sending, progress, blocked, issues, discardField, resolveConflict, volatileDrafts } = useChanges()
const { info } = usePanel()
const { readAgain } = useConfig()
const checking = ref(false)
const checked = ref(false)
const readError = ref('')
const toast = useToast()
const live = useLivePanel()
const disarmNotice = useDisarmNotice()
const riskAccepted = ref(false)
let editing = false
const batch = ref<{ key: string, title: string }[]>([])
watch(() => open.value ? changes.value : null, () => {
  riskAccepted.value = false
}, { deep: true, flush: 'sync' })
watch(count, (n) => {
  if (!n && !sending.value)
    open.value = false
})
watch(open, (showing) => {
  if (showing)
    editing = false
  riskAccepted.value = false
  checked.value = false
  batch.value = []
  readError.value = ''
})
const statusBadges = {
  'Not sent': { color: 'neutral', icon: 'i-lucide-pause' },
  'Waiting': { color: 'neutral', icon: 'i-lucide-hourglass' },
  'Sending': { color: 'primary', icon: 'i-lucide-loader-circle' },
  'Saved': { color: 'success', icon: 'i-lucide-check' },
  'Failed': { color: 'error', icon: 'i-lucide-circle-x' },
} as const
const finished = computed(() => Object.values(progress.value).filter(s => s === 'Failed' || s === 'Saved').length)

const writesOff = computed(() => info.value && !info.value.writes)
const lock = computed(() => {
  if (writesOff.value)
    return 'Sending changes is turned off on the alarm service.'
  if (!live.value)
    return 'Waiting for current panel status before sending.'
  if (disarmNotice.value)
    return `${disarmNotice.value} Disarm all areas before sending.`
  return ''
})
const needsRisk = computed(() => risky.value && !riskAccepted.value)
const riskVisible = useElementVisibility(useTemplateRef('riskCheck'))
const canSend = computed(() => changes.value.length && !lock.value && !sending.value && !checking.value && !blocked.value && !needsRisk.value)
const keyOf = (c: Change) => `${c.resource.key}/${c.number}`
const byKey = computed(() => new Map(changes.value.map(c => [
  keyOf(c),
  c,
] as const)))
const failed = computed(() => changes.value.filter(c => c.failure))
// A later read (including an automatic panel update) can confirm a lost
// reply. Summarise the outstanding items using their latest comparison.
const resultSummary = computed(() => {
  if (!batch.value.length || sending.value)
    return ''
  const saved = batch.value.filter(entry => progress.value[entry.key] === 'Saved').length
  const pending = changes.value.filter(c => progress.value[keyOf(c)] === 'Not sent').length
  const refused = changes.value.filter(c => progress.value[keyOf(c)] === 'Failed')
  const observed = refused.filter(c => c.observed)
  const matched = observed.filter(c => Object.keys(c.after).every(k => onPanel(c, k))).length
  const errors = refused.filter(c => c.failure && !c.observed).length
  const changed = observed.length - matched
  return [
    saved && `${saved} saved`,
    errors && `${errors} failed`,
    matched && `${matched} already on panel`,
    changed && `${changed} changed on panel`,
    pending && `${pending} not sent`,
  ].filter(Boolean).join(' · ')
})
const current = computed(() => batch.value.find(entry => progress.value[entry.key] === 'Sending'))

/** The changes as before-and-after boxes, each with a link to where its setting is edited. */
const groups = computed<Array<DiffGroup & { target: string }>>(() => changes.value.map((c) => {
  if (wholeHoliday(c)) {
    return {
      key: keyOf(c),
      target: `review-${keyOf(c)}`,
      title: `Holiday ${c.number}`,
      to: {
        path: '/settings/holidays',
        query: {
          item: String(c.number),
        },
      },
      rows: [
        {
          label: 'Holiday date',
          before: holidayReading(c.before).label,
          after: holidayReading(c.after).label,
          risk: c.resource.fields.find(f => f.risk)?.risk,
        },
      ],
    }
  }
  const keys = Object.keys(c.after)
  const first = keys.length === 1 && c.resource.fields.find(f => f.key === keys[0])
  return {
    key: keyOf(c),
    target: `review-${keyOf(c)}`,
    title: c.title,
    to: first
      ? settingPlace(c.resource, first, c.number).to
      : undefined,
    rows: keys.map((k) => {
      const f = c.resource.fields.find(field => field.key === k)
      return {
        key: k,
        label: f
          ? fieldLabel(f)
          : k,
        ref: f?.ref,
        to: f && !first
          ? settingPlace(c.resource, f, c.number).to
          : undefined,
        before: reviewValue(c.resource.key, f, c.before[k]),
        after: reviewValue(c.resource.key, f, c.after[k]),
        risk: f?.risk,
      }
    }),
  }
}))
// A single item can have a long list of changes. Jump to the setting
// itself when it has its own edit link, otherwise show the complete card.
const destinations = computed(() => groups.value.flatMap(group => group.rows.map(row => ({
  label: row.to ? row.label : group.title,
  target: row.to
    ? `${group.target}/${row.key}`
    : group.target,
  description: row.to ? group.title : row.label,
}))))
const canJump = computed(() => !sending.value && count.value > 4)
const description = computed(() => {
  if (sending.value)
    return 'Keep this tab open until sending finishes. Submitted changes cannot be cancelled.'
  if (!changes.value.length)
    return undefined
  return `${count.value} ${count.value === 1
    ? 'change'
    : 'changes'} · ${changes.value.length} ${changes.value.length === 1
    ? 'item'
    : 'items'}`
})

function focusSection(id: string, block: ScrollLogicalPosition = 'start') {
  const el = document.getElementById(id)
  el?.focus({ preventScroll: true })
  el?.scrollIntoView({ block })
}

function edit() {
  editing = true
  open.value = false
}

function returnFocus(event: Event) {
  // The opener may have been inside the bulk drawer, or the Review button
  // may have disappeared after a send. Let a new editor take focus itself.
  if (editing)
    return
  const target = document.getElementById('review-trigger') ?? document.getElementById('bulk-edit-trigger')
    ?? document.querySelector<HTMLElement>('[role="main"]')
  if (target) {
    event.preventDefault()
    target.focus({ preventScroll: true })
  }
}

async function updateItem(key: string, apply: (c: Change) => void) {
  const change = byKey.value.get(key)
  if (!change)
    return
  const index = changes.value.indexOf(change)
  apply(change)
  await nextTick()
  // Keep the keyboard at this comparison or its nearest remaining neighbour.
  const next = groups.value[Math.min(index, groups.value.length - 1)]
  if (open.value && next)
    focusSection(next.target, 'nearest')
}

async function checkFailed() {
  if (checking.value || !live.value)
    return
  checking.value = true
  checked.value = false
  readError.value = ''
  try {
    for (const resource of new Set(failed.value.map(c => c.resource.key)))
      await readAgain(resource)
    checked.value = true
  }
  catch (err) {
    readError.value = explainError(err)
  }
  finally {
    checking.value = false
  }
}

const confirmDiscard = ref(false)
function discardAll() {
  confirmDiscard.value = false
  discard()
  open.value = false
}

async function sendAll() {
  if (!canSend.value)
    return
  readError.value = ''
  checked.value = false
  batch.value = changes.value.map(c => ({
    key: keyOf(c),
    title: c.title,
  }))
  const pending = send(riskAccepted.value, () => !lock.value)
  await nextTick()
  focusSection('review-progress')
  const results = await pending
  const saved = results.filter(r => r.ok).length
  if (saved < batch.value.length && changes.value.length) {
    await nextTick()
    focusSection('review-result')
  }
  else if (saved) {
    toast.add({
      title: saved === 1
        ? '1 item saved to the panel'
        : `${saved} items saved to the panel`,
      color: 'success',
      icon: 'i-lucide-check',
    })
  }
  if (!changes.value.length) {
    open.value = false
    riskAccepted.value = false
  }
}
</script>

<template>
  <USlideover
    v-model:open="open" :dismissible="!sending" :close="!sending" title="Review changes" :description="description"
    :content="{ onCloseAutoFocus: returnFocus }" :ui="{ content: 'sm:max-w-xl', wrapper: 'flex-1' }"
  >
    <template v-if="canJump" #actions>
      <JumpMenu :links="destinations" align="end" search="Find an item or setting">
        <UButton size="sm" class="-my-0.5 self-start" variant="outline" color="neutral" label="Find" aria-label="Find a change" icon="i-lucide-search" />
      </JumpMenu>
    </template>
    <template #body>
      <div v-if="sending" class="space-y-3">
        <div id="review-progress" tabindex="-1" class="sticky top-0 z-1 space-y-2 bg-default pb-3 text-sm outline-none">
          <UProgress
            :model-value="finished" :max="batch.length"
            :get-value-label="() => 'Sending settings'" :get-value-text="(value, total) => `${value} of ${total} complete`"
          />
          <p role="status" class="flex flex-wrap justify-between gap-1 tabular-nums">
            <span class="font-medium wrap-anywhere text-highlighted">Sending {{ current?.title }}</span>
            <span class="text-muted">{{ finished }} of {{ batch.length }} complete</span>
          </p>
        </div>
        <div v-for="entry in batch" :key="entry.key" class="flex items-start justify-between gap-2 text-sm wrap-anywhere">
          <span class="py-0.5">{{ entry.title }}</span>
          <UBadge
            v-bind="statusBadges[progress[entry.key] ?? 'Waiting']"
            :label="progress[entry.key] ?? 'Waiting'" variant="subtle" class="shrink-0"
            :ui="{ leadingIcon: progress[entry.key] === 'Sending' ? 'motion-safe:animate-spin' : '' }"
          />
        </div>
      </div>
      <UEmpty v-else-if="!changes.length" icon="i-lucide-check" title="No changes waiting" variant="naked" />
      <div v-else class="space-y-4">
        <UAlert
          v-if="volatileDrafts" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
          title="This browser couldn’t store your changes" description="Reloading or closing this tab will lose the remaining changes."
        />
        <div v-if="resultSummary || failed.length || checked" id="review-result" tabindex="-1" role="status" class="space-y-2 outline-none">
          <UAlert
            v-if="checked" title="Panel values checked" color="info" variant="subtle" icon="i-lucide-list-checks"
            description="Review the remaining changes below before sending." :ui="{ root: 'gap-2 p-3' }"
          />
          <UAlert
            v-else :title="resultSummary || 'Some changes weren’t confirmed'" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
            description="Only the remaining changes are shown below. Check them before sending again."
            :ui="{ root: 'gap-2 p-3', title: 'text-balance' }"
          >
            <template v-if="failed.length" #actions>
              <UButton
                label="Check panel values" icon="i-lucide-refresh-cw" size="sm" color="neutral" variant="outline"
                :disabled="!live" :loading="checking" @click="checkFailed"
              />
            </template>
          </UAlert>
          <UAlert v-if="readError" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn’t check panel values" :description="readError" />
        </div>
        <DiffList :groups="groups" before-label="Previous value" after-label="Your change">
          <template #setting="{ row, group }">
            <ULink
              v-if="row.to" :id="`${group.target}/${row.key}`" :to="row.to" :aria-label="`Edit ${row.label} · ${group.title}`"
              class="scroll-mt-4 text-primary underline" @click="edit"
            >
              {{ row.label }}
            </ULink>
            <template v-else>
              {{ row.label }}
            </template>
          </template>
          <template #setting-actions="{ row, group }">
            <div v-if="row.key && group.rows.length > 1 && !issues.get(group.key)?.inactive.includes(row.key)" class="mt-1 shrink-0 @max-[22rem]/diff:-mt-1">
              <UButton
                size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" class="-ms-1.5"
                label="Discard" :aria-label="`Discard ${row.label} · ${group.title}`" @click="updateItem(group.key, c => discardField(c, row.key!))"
              />
            </div>
          </template>
          <template #actions="{ group }">
            <UButton
              v-if="group.to" :to="group.to" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" label="Edit"
              :aria-label="`Edit ${group.title}`" :ui="{ leadingIcon: 'hidden @md/diff:block' }" @click="edit"
            />
            <UButton
              size="xs" color="neutral" variant="ghost" icon="i-lucide-trash-2" :label="group.rows.length > 1 ? 'Discard item' : 'Discard'"
              :ui="{ leadingIcon: 'hidden @md/diff:block' }" :aria-label="`Discard item · Discard changes to ${group.title}`" @click="updateItem(group.key, discard)"
            />
          </template>
          <template #footer="{ group }">
            <p v-if="byKey.get(group.key)?.failure" class="flex items-start gap-2 border-t border-default bg-error/5 px-3 py-2 text-sm wrap-anywhere text-error sm:px-4">
              <UIcon name="i-lucide-circle-x" class="mt-0.5 shrink-0" />
              {{ byKey.get(group.key)?.failure }}
            </p>
            <p v-else-if="batch.length && progress[group.key] === 'Not sent'" class="flex items-center gap-2 border-t border-default px-3 py-2 text-sm text-muted sm:px-4">
              <UIcon name="i-lucide-pause" /> Not sent
            </p>
            <ReviewProblems
              v-if="issues.has(group.key)" :issue="issues.get(group.key)!" @edit="edit"
              @resolve="(field, keep) => updateItem(group.key, c => resolveConflict(c, field, keep))"
              @discard="field => updateItem(group.key, c => discardField(c, field))"
            />
          </template>
        </DiffList>
        <UAlert v-if="risky && !writesOff" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Risky changes" :ui="{ root: 'gap-2 p-3' }">
          <template #description>
            <p id="risk-explanation">
              Review the effects listed under each change before sending.
            </p>
            <UCheckbox id="review-risk" ref="riskCheck" v-model="riskAccepted" class="mt-2" label="I understand the risks" aria-describedby="risk-explanation" />
          </template>
        </UAlert>
      </div>
    </template>
    <template v-if="changes.length && !sending" #footer>
      <div class="w-full space-y-2">
        <p v-if="lock" role="status" class="flex items-start gap-2 text-sm text-muted">
          <UIcon :name="live ? 'i-lucide-lock' : 'i-lucide-unplug'" class="mt-0.5 shrink-0" />
          {{ lock }}
        </p>
        <UButton
          v-if="blocked" size="sm" variant="soft" color="warning" icon="i-lucide-triangle-alert" trailing-icon="i-lucide-arrow-up-right"
          :label="`Review ${issues.size} ${issues.size === 1 ? 'item' : 'items'} needing attention`" :ui="{ label: 'whitespace-normal text-start' }"
          @click="focusSection(`review-${issues.keys().next().value}`)"
        />
        <UButton
          v-else-if="needsRisk && !writesOff && !riskVisible" size="sm" variant="soft" color="warning" icon="i-lucide-triangle-alert" trailing-icon="i-lucide-arrow-down"
          label="Review risks before sending" aria-controls="review-risk" @click="focusSection('review-risk', 'center')"
        />
        <div class="flex flex-wrap items-center justify-between gap-2">
          <UButton color="neutral" variant="ghost" icon="i-lucide-trash-2" label="Discard all" @click="confirmDiscard = true" />
          <UButton v-if="writesOff" color="neutral" variant="outline" label="Done" @click="open = false" />
          <UButton v-else icon="i-lucide-send" label="Send to panel" :disabled="!canSend" @click="sendAll" />
        </div>
      </div>
    </template>
  </USlideover>

  <UModal v-model:open="confirmDiscard" title="Discard every change?" :description="`${changes.length} ${changes.length === 1 ? 'item' : 'items'} waiting. This discards the remaining edits without changing the panel.`">
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Keep them" @click="confirmDiscard = false" />
        <UButton color="error" variant="soft" icon="i-lucide-trash-2" label="Discard all" @click="discardAll" />
      </div>
    </template>
  </UModal>
</template>
