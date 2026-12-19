<script setup lang="ts">
// Every staged change, before and after, then one button to send them all to the panel.

const open = defineModel<boolean>('open', { default: false })
const { changes, discard, send, risky, sending, progress, blocked, resolveConflict, stage } = useChanges()
const { info } = usePanel()
const toast = useToast()
const live = useLivePanel()
const riskAccepted = ref(false)
watch(changes, () => {
  riskAccepted.value = false
}, { deep: true, flush: 'sync',
})
watch(open, () => {
  riskAccepted.value = false
})
const batch = ref<{ key: string, title: string }[]>([])
const finished = computed(() => Object.values(progress.value).filter(s => s === 'Failed' || s === 'Saved').length)

const writesOff = computed(() => info.value && !info.value.writes)

function fieldOf(resourceKey: string, key: string) {
  return changes.value.find(c => c.resource.key === resourceKey)?.resource.fields.find(f => f.key === key)
}

const keyOf = (c: { resource: { key: string }, number: number }) => `${c.resource.key}/${c.number}`

/** The changes as before-and-after boxes, each with a link to where its setting is edited. */
const groups = computed(() => changes.value.map((c) => {
  const keys = Object.keys(c.after)
  const first = keys.length === 1 && fieldOf(c.resource.key, keys[0]!)
  return {
    key: keyOf(c),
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
        before: f
          ? formatValue(f, c.before[k])
          : String(c.before[k]),
        after: f
          ? formatValue(f, c.after[k])
          : String(c.after[k]),
        risk: f?.risk,
      }
    }),
  }
}))
const changeOf = (key: string) => changes.value.find(c => keyOf(c) === key)

const confirmDiscard = ref(false)
function discardAll() {
  confirmDiscard.value = false
  discard()
}

async function sendAll() {
  if (!live.value || sending.value || blocked.value)
    return
  batch.value = changes.value.map(c => ({
    key: keyOf(c),
    title: c.title,
  }))
  const results = await send(riskAccepted.value)
  const saved = results.filter(r => r.ok).length
  if (saved) {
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
  <USlideover v-model:open="open" :dismissible="!sending" :close="!sending" title="Review changes" :description="sending ? 'Keep this tab open until sending finishes. Submitted changes cannot be cancelled.' : 'Nothing reaches the panel until you send it.'" :ui="{ content: 'sm:max-w-xl' }">
    <template #body>
      <div v-if="sending" role="status" class="space-y-4">
        <UProgress :model-value="finished" :max="batch.length" aria-label="Sending settings" />
        <p>Sending changes · {{ finished }} of {{ batch.length }} complete</p>
        <div v-for="entry in batch" :key="entry.key" class="flex justify-between gap-2">
          {{ entry.title }}<UBadge :label="progress[entry.key]" color="neutral" />
        </div>
      </div>
      <UEmpty v-else-if="!changes.length" icon="i-lucide-check-check" title="No changes waiting" variant="naked" />
      <div v-else class="space-y-4">
        <UAlert
          v-if="writesOff"
          color="neutral"
          variant="subtle"
          icon="i-lucide-lock"
          title="Changes are turned off on the service"
          description="Sending changes is turned off in the alarm service's settings, so these can be reviewed but not sent yet."
        />
        <UAlert v-if="!live" title="Waiting for current panel status before sending" color="warning" />
        <div v-for="c in changes" :key="keyOf(c)" class="space-y-2">
          <UAlert v-if="c.failure" :title="c.title" :description="c.failure" color="error" variant="subtle" />
          <div v-for="f in c.resource.fields.filter(f => conflicts(c).includes(f.key))" :key="f.key" class="space-y-2 text-sm">
            <strong>{{ c.title }} · {{ fieldLabel(f) }}</strong>
            <p>When editing began · {{ formatValue(f, c.before[f.key]) }}</p>
            <p>Now on panel · {{ formatValue(f, c.observed?.[f.key]) }}</p>
            <p>Your change · {{ formatValue(f, c.after[f.key]) }}</p>
            <div class="flex flex-wrap gap-2">
              <UButton label="Use panel value" variant="outline" @click="resolveConflict(c, f.key, false)" />
              <UButton label="Review my change against the new value" @click="resolveConflict(c, f.key, true)" />
            </div>
          </div>
          <div v-for="k in inactiveKeys(c)" :key="k" class="text-sm">
            {{ c.title }} · {{ fieldOf(c.resource.key, k)?.label }} no longer applies.
            <UButton label="Discard this field" variant="outline" @click="stage(c.resource, { number: c.number, values: { ...c.dependencies, ...c.before } }, c.title, k, c.before[k]!)" />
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
            <UButton v-if="group.to" :to="group.to" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" label="Edit" @click="open = false" />
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" label="Discard item" :aria-label="`Discard item · Discard changes to ${group.title}`" @click="changeOf(group.key) && discard(changeOf(group.key)!)" />
          </template>
        </DiffList>
        <UAlert v-if="risky && !writesOff" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Some of these are risky settings">
          <template #description>
            <p>Review the effects listed under each change.</p>
            <UCheckbox v-model="riskAccepted" class="mt-2" label="I understand, send them anyway" />
          </template>
        </UAlert>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full items-center justify-between gap-2">
        <UButton v-if="changes.length && !sending" color="neutral" variant="ghost" label="Discard all" @click="confirmDiscard = true" />
        <span v-else />
        <UButton
          v-if="changes.length && !writesOff && !sending"
          icon="i-lucide-send"
          label="Send to panel"
          :disabled="!live || blocked || (risky && !riskAccepted)"
          @click="sendAll"
        />
      </div>
    </template>
  </USlideover>

  <UModal v-model:open="confirmDiscard" title="Discard every change?" :description="`${changes.length} ${changes.length === 1 ? 'item' : 'items'} waiting. Nothing has been sent, so the panel keeps what it has.`">
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Keep them" @click="confirmDiscard = false" />
        <UButton color="error" variant="soft" icon="i-lucide-trash-2" label="Discard all" @click="discardAll" />
      </div>
    </template>
  </UModal>
</template>
