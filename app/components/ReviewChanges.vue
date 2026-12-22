<script setup lang="ts">
import type { DiffGroup } from './DiffList.vue'
import type { Field, FieldValue } from '~/utils/types'

// Every staged change, before and after, then one button to send them all to the panel.

const open = defineModel<boolean>('open', { default: false })
const { changes, count, discard, send, risky, sending, progress, blocked, resolveConflict, stage, volatileDrafts } = useChanges()
const { info } = usePanel()
const toast = useToast()
const live = useLivePanel()
const disarmNotice = useDisarmNotice()
const riskAccepted = ref(false)
const resultSummary = ref('')
watch(() => open.value ? changes.value : null, () => {
  riskAccepted.value = false
}, { deep: true, flush: 'sync' })
watch(open, () => {
  riskAccepted.value = false
  resultSummary.value = ''
})
const batch = ref<{ key: string, title: string }[]>([])
const statusBadges = {
  Waiting: { color: 'neutral', icon: 'i-lucide-hourglass' },
  Sending: { color: 'primary', icon: 'i-lucide-loader-circle' },
  Saved: { color: 'success', icon: 'i-lucide-check' },
  Failed: { color: 'error', icon: 'i-lucide-circle-x' },
} as const
const finished = computed(() => Object.values(progress.value).filter(s => s === 'Failed' || s === 'Saved').length)

const writesOff = computed(() => info.value && !info.value.writes)
const canSend = computed(() => !writesOff.value && live.value && !disarmNotice.value && !sending.value && !blocked.value && (!risky.value || riskAccepted.value))

const issues = computed(() => changes.value.map((change) => {
  const keys = wholeHoliday(change)
    ? conflicts(change).slice(0, 1)
    : conflicts(change)
  return {
    change,
    fields: change.resource.fields.filter(f => keys.includes(f.key)),
    inactive: inactiveKeys(change),
    invalid: textIssues(change),
  }
}).filter(i => i.change.failure || i.fields.length || i.inactive.length || i.invalid.length))

function reading(resource: string, field: Field | undefined, value: FieldValue | undefined) {
  if (!field)
    return String(value)
  return twoLineMessage(resource, field)
    ? messageReading(value)
    : formatValue(field, value)
}

function fieldOf(resourceKey: string, key: string) {
  return changes.value.find(c => c.resource.key === resourceKey)?.resource.fields.find(f => f.key === key)
}

const keyOf = (c: { resource: { key: string }, number: number }) => `${c.resource.key}/${c.number}`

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
  const first = keys.length === 1 && fieldOf(c.resource.key, keys[0]!)
  return {
    key: keyOf(c),
    target: `review-${keyOf(c)}`,
    title: c.title,
    to: first
      ? settingPlace(c.resource, first, c.number).to
      : undefined,
    rows: keys.map((k) => {
      const f = fieldOf(c.resource.key, k)
      return {
        label: f
          ? fieldLabel(f)
          : k,
        ref: f?.ref,
        to: f && !first
          ? settingPlace(c.resource, f, c.number).to
          : undefined,
        before: reading(c.resource.key, f, c.before[k]),
        after: reading(c.resource.key, f, c.after[k]),
        risk: f?.risk,
      }
    }),
  }
}))
const destinations = computed(() => groups.value.map(group => ({
  label: group.title,
  target: group.target,
  description: group.rows.map(row => row.label).join(', '),
})))
const canJump = computed(() => !sending.value && changes.value.length > 4)
const description = computed(() => {
  if (sending.value)
    return 'Keep this tab open until sending finishes. Submitted changes cannot be cancelled.'
  if (!changes.value.length)
    return undefined
  if (resultSummary.value && issues.value.length)
    return resultSummary.value
  return canJump.value
    ? `${count.value} changes · ${changes.value.length} items`
    : 'Nothing reaches the panel until you send it.'
})
const changeOf = (key: string) => changes.value.find(c => keyOf(c) === key)

const confirmDiscard = ref(false)
function discardAll() {
  confirmDiscard.value = false
  discard()
  open.value = false
}

async function sendAll() {
  if (!canSend.value)
    return
  resultSummary.value = ''
  batch.value = changes.value.map(c => ({
    key: keyOf(c),
    title: c.title,
  }))
  const results = await send(riskAccepted.value)
  const saved = results.filter(r => r.ok).length
  if (saved < results.length) {
    resultSummary.value = saved
      ? `${saved} of ${results.length} items saved. Review the remaining changes.`
      : 'No changes confirmed. Check the messages below.'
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
    :ui="{ content: 'sm:max-w-xl', wrapper: 'flex-1' }"
  >
    <template v-if="canJump" #actions>
      <JumpMenu :links="destinations" align="end" search="Find an item or setting">
        <UButton size="sm" class="-my-0.5 self-start" variant="outline" color="neutral" label="Find" aria-label="Find a change" icon="i-lucide-search" />
      </JumpMenu>
    </template>
    <template #body>
      <div v-if="sending" class="space-y-3">
        <UProgress
          :model-value="finished" :max="batch.length"
          :get-value-label="() => 'Sending settings'" :get-value-text="(value, total) => `${value} of ${total} complete`"
        />
        <p role="status" class="text-sm text-muted tabular-nums">
          Sending changes · {{ finished }} of {{ batch.length }} complete
        </p>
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
        <UAlert
          v-if="writesOff"
          color="neutral"
          variant="subtle"
          icon="i-lucide-lock"
          title="Changes are turned off on the service"
          description="Sending changes is turned off in the alarm service's settings, so these can be reviewed but not sent yet."
        />
        <UAlert v-if="!live" title="Waiting for current panel status before sending" color="warning" icon="i-lucide-unplug" />
        <UAlert
          v-else-if="!writesOff && disarmNotice" color="warning" variant="subtle" icon="i-lucide-lock"
          :title="disarmNotice" description="You can send these changes once all areas are disarmed."
        />
        <div v-for="{ change: c, fields, inactive, invalid } in issues" :key="keyOf(c)" class="space-y-3 wrap-anywhere">
          <UAlert
            v-if="c.failure || fields.length" :title="c.title" :description="c.failure || 'The panel value has changed. Review it before sending.'"
            color="error" variant="subtle" icon="i-lucide-circle-x"
          />
          <div v-for="f in fields" :key="f.key" class="space-y-2 text-sm">
            <h3 class="font-semibold text-highlighted">
              {{ wholeHoliday(c) ? 'Holiday date' : fieldLabel(f) }}
            </h3>
            <dl class="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 [&>dt]:text-xs">
              <dt class="text-muted">
                When editing began
              </dt>
              <dd class="whitespace-pre-wrap">
                {{ wholeHoliday(c) ? holidayReading(c.before).label : reading(c.resource.key, f, c.before[f.key]) }}
              </dd>
              <dt class="text-muted">
                Now on panel
              </dt>
              <dd class="font-medium whitespace-pre-wrap text-highlighted">
                {{ wholeHoliday(c) && c.observed ? holidayReading(c.observed).label : reading(c.resource.key, f, c.observed?.[f.key]) }}
              </dd>
              <dt class="text-muted">
                Your change
              </dt>
              <dd class="font-medium whitespace-pre-wrap text-highlighted">
                {{ wholeHoliday(c) ? holidayReading(c.after).label : reading(c.resource.key, f, c.after[f.key]) }}
              </dd>
            </dl>
            <div class="flex flex-wrap gap-2">
              <UButton icon="i-lucide-server" label="Use panel value" color="neutral" variant="outline" class="max-sm:w-full max-sm:justify-center" @click="resolveConflict(c, f.key, false)" />
              <UButton
                icon="i-lucide-git-compare" label="Review my change against the new value" class="max-w-full max-sm:w-full max-sm:justify-center"
                :ui="{ label: 'text-center whitespace-normal text-balance' }"
                @click="resolveConflict(c, f.key, true)"
              />
            </div>
          </div>
          <UAlert
            v-for="{ field, error } in invalid" :key="field.key" color="error" variant="subtle" icon="i-lucide-type"
            :title="`${c.title} · ${fieldLabel(field)}`" :description="error"
          >
            <template #actions>
              <UButton
                :to="settingPlace(c.resource, field, c.number).to"
                :aria-label="`Edit ${fieldLabel(field)}`" label="Edit" icon="i-lucide-pencil"
                color="neutral" variant="outline" size="sm" @click="open = false"
              />
            </template>
          </UAlert>
          <div v-for="k in inactive" :key="k" class="flex flex-wrap items-center gap-2 text-sm">
            {{ c.title }} · {{ fieldOf(c.resource.key, k)?.label }} no longer applies.
            <UButton icon="i-lucide-trash-2" label="Discard this field" variant="outline" @click="stage(c.resource, { number: c.number, values: { ...c.dependencies, ...c.before } }, c.title, k, c.before[k]!)" />
          </div>
        </div>
        <DiffList :groups="groups" before-label="When editing began" after-label="After sending">
          <template #setting="{ row }">
            <ULink v-if="row.to" :to="row.to" class="text-primary underline" @click="open = false">
              {{ row.label }}
            </ULink>
            <template v-else>
              {{ row.label }}
            </template>
          </template>
          <template #actions="{ group }">
            <UButton v-if="group.to" :to="group.to" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" label="Edit" :aria-label="`Edit ${group.title}`" :ui="{ leadingIcon: 'hidden @xs/diff:block' }" @click="open = false" />
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-trash-2" label="Discard item" :ui="{ leadingIcon: 'hidden @xs/diff:block' }" :aria-label="`Discard item · Discard changes to ${group.title}`" @click="changeOf(group.key) && discard(changeOf(group.key)!)" />
          </template>
        </DiffList>
        <UAlert v-if="risky && !writesOff" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Risky changes" :ui="{ root: 'gap-2 p-3' }">
          <template #description>
            <p>Review the effects listed under each change.</p>
            <UCheckbox v-model="riskAccepted" class="mt-2" label="I understand the risks" />
          </template>
        </UAlert>
      </div>
    </template>
    <template v-if="changes.length && !sending" #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <UButton color="neutral" variant="ghost" icon="i-lucide-trash-2" label="Discard all" @click="confirmDiscard = true" />
        <UButton
          v-if="!writesOff" icon="i-lucide-send" label="Send to panel"
          :disabled="!canSend"
          @click="sendAll"
        />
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
