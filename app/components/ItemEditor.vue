<script setup lang="ts">
import type { Field, Item, Resource } from '~/utils/types'

// Every field of one item (a zone, a user...), in the manual's sections, editable where the
// service allows. Edits go to the staged changes, not the panel.

const props = defineProps<{
  resource: Resource
  item: Item
  filter?: string
  /** Only these sections (a topic page's part of a panel-wide list). */
  only?: string[]
  onlyChanged?: boolean
  hideSection?: boolean
  /** Standalone editors sit under the page title. Cards and drawers have their own heading. */
  sectionHeading?: 'h2' | 'h3'
  assignment?: string
  listOrder?: 'section' | 'keypad'
}>()
const emit = defineEmits<{ clear: [] }>()
const route = useRoute()
const exact = computed(() => props.filter && props.filter === route.query.find
  ? route.query.field
  : undefined)
const { stage, current, effective } = useChanges()
const { clipboard, copy, canPaste, paste, preview } = useCopy()
const previewOpen = ref(false)
const plan = computed(() => preview(props.resource, props.item))
const changedOnly = ref(false)
const toast = useToast()
const title = computed(() => itemTitle(props.resource, props.item.number, props.item.values))
// Copying only helps when there's another one to paste onto.
const anyWritable = computed(() => !props.only && props.resource.count > 1 && props.resource.fields.some(f => f.writable && f.kind !== 'text'))

const arc = computed(() => props.resource.key === 'arcs')
const copyNote = computed(() => props.resource.key === 'users'
  ? 'Names, codes, tags and keyfobs are excluded.'
  : arc.value
    ? 'Includes stored options for other protocols. Phone numbers, account number and client ID are excluded.'
    : props.resource.key === 'keypads'
      ? 'Zone mappings are included. Check each input’s zone number before sending.'
      : 'Names aren\'t copied.')
function doCopy() {
  copy(props.resource, props.item, title.value)
  toast.add({ title: `Copied ${title.value}'s settings`, description: copyNote.value, icon: 'i-lucide-copy' })
}

function doPaste() {
  previewOpen.value = false
  const n = paste(props.resource, props.item, title.value)
  toast.add(n
    ? {
        title: `${n} ${n === 1
          ? 'setting'
          : 'settings'} from ${clipboard.value?.title} staged`,
        description: 'Review and send them as usual.',
        color: 'success',
        icon: 'i-lucide-clipboard-paste',
      }
    : { title: 'Nothing to change: the settings already match', color: 'neutral', icon: 'i-lucide-check' })
}
// Badges only help when a page mixes confirmed and unconfirmed settings; when none are
// confirmed, the page says so once.
const mixed = computed(() => props.resource.fields.some(f => f.status === 'verified')
  && props.resource.fields.some(f => f.status !== 'verified'))
// The values with this item's staged changes, so a field that depends on another (an output's
// type on its group) follows the change before it's sent.
const staged = computed(() => effective(props.resource.key, props.item))
const outputType = computed(() => outputChoice(props.resource, staged.value))
// A user's code has its own control (UserCode, in the code's place), which stays current after a
// change.
const isUserCode = (f: Field) => props.resource.key === 'users' && f.key === 'code'
// An ARC keeps settings for several protocols. Hide only inactive,
// unchanged fields, never a search result or a draft awaiting review.
const showStored = ref(false)
watch(() => props.item.number, () => showStored.value = false)
const inactive = computed(() => arc.value && !props.filter && !changedOnly.value
  ? props.resource.fields.filter(f => inactiveBecause(f, staged.value, props.resource.fields))
  : [])
const timer = computed(() => props.resource.key === 'control_timers')
function matchesFilter(f: Field) {
  if (!exact.value) {
    return matches(f, props.filter ?? '', props.resource.key === 'messages'
      ? props.item.values[f.key]
      : undefined)
  }
  if (timer.value && typeof exact.value === 'string')
    return readingKey(props.resource.key, exact.value) === readingKey(props.resource.key, f.key)
  return exact.value === f.key
}
const shownFields = computed(() => props.resource.fields
  .filter(f => showStored.value || !inactive.value.includes(f) || !sameValue(staged.value[f.key], props.item.values[f.key]))
  .filter(f => !props.only || props.only.includes(f.section ?? ''))
  .filter(f => applies(f, staged.value) && matchesFilter(f) && (!(props.onlyChanged || changedOnly.value) || !sameValue(staged.value[f.key], props.item.values[f.key]))))
const reportRisk = computed(() => sharedReportRisk(props.resource.key, shownFields.value))
// Fields few people need (a record of what the keypad was last told) go under More, unless
// they're what was searched for. A section whose settings share one manual reference (Zone setup
// (5.1)) shows it once, by its heading, unless it only repeats the heading.
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const groups = computed(() => sections(shownFields.value.filter(f => !f.detail || props.filter), props.listOrder === 'keypad').map((g) => {
  const refs = new Set(g.fields.filter(f => !isUserCode(f)).map(f => f.ref))
  const ref = refs.size === 1 && g.fields.length > 1
    ? g.fields.find(f => !isUserCode(f))?.ref
    : undefined
  return {
    ...g,
    repeatsLabel: props.listOrder && g.fields.length === 1 && sameText(g.name, g.fields[0]!.label),
    ref,
    shownRef: ref && !sameText(ref, g.name)
      ? ref
      : undefined,
  }
}))
const details = computed(() => props.filter
  ? []
  : shownFields.value.filter(f => f.detail))

const sectionID = (name: string) => settingSectionID(props.resource.key, name)
const reason = computed(() => {
  const field = props.resource.fields.find(f => f.key === exact.value)
  if (field?.exclude_when)
    return 'Keyswitch attributes have different meanings. Check them at the keypad.'
  const w = field?.when
  const f = props.resource.fields.find(f => f.key === w?.field)
  return f && w
    ? `Requires ${f.label} · ${formatValue(f, w.equals)}. Current value · ${formatValue(f, staged.value[f.key])}.`
    : undefined
})
watch(() => props.filter, () => {
  changedOnly.value = false
})
// Presets apply only when every field is writable. Engineer and master users keep theirs.
const presets = computed(() => (props.resource.presets ?? []).filter(p => !(props.resource.key === 'users' && props.item.number <= 1)
  && Object.keys(p.values).every(k => props.resource.fields.some(f => f.key === k && f.writable))))
const presetMatch = computed(() => matchingPreset(presets.value, staged.value))
const presetItems = computed(() => presets.value.map(p => ({ label: p.name, description: p.help, value: p.name })))
// The type choice goes after the item's own fields (a user's name and code), just above the
// options it sets.
const blocks = computed(() => {
  const list: Array<{ key: string, group?: typeof groups.value[number] }> = groups.value.map(g => ({ key: `group-${g.name}`, group: g }))
  if (presets.value.length && !props.filter && !changedOnly.value) {
    const keys = new Set(presets.value.flatMap(p => Object.keys(p.values)))
    const at = list.findIndex(b => b.group?.fields.some(f => keys.has(f.key)))
    list.splice(at < 0
      ? list.length
      : at, 0, { key: 'presets' })
  }
  return list
})
const sectionLinks = computed(() => blocks.value.flatMap(({ group }) => {
  const label = group ? group.name : 'User type presets'
  return label
    ? [
        {
          label,
          target: sectionID(label),
        },
      ]
    : []
}))
const showChangedOnly = computed(() => !props.only && props.resource.fields.length > 8)
// A filtered topic or panel-wide list already has a clear button in the page toolbar.
// An item drawer needs its own because the toolbar is behind the drawer.
const showToolbar = computed(() => !props.listOrder && !props.only && (props.filter
  ? props.resource.count > 1
  : showChangedOnly.value || sectionLinks.value.length > 2 || anyWritable.value))
function applyPreset(name: string | undefined) {
  const p = presets.value.find(x => x.name === name)
  if (!p)
    return
  for (const [k, v] of Object.entries(p.values))
    stage(props.resource, props.item, title.value, k, v)
}
</script>

<template>
  <div v-if="resource.key === 'holidays'">
    <HolidayEditor :item="item" :resource="resource" />
  </div>
  <div v-else class="@container/editor space-y-6">
    <div v-if="showToolbar" class="flex flex-wrap items-center gap-2">
      <UButton v-if="filter" icon="i-lucide-eye" label="Show all settings" size="sm" variant="outline" @click="emit('clear')" />
      <template v-else>
        <USwitch v-if="showChangedOnly" v-model="changedOnly" label="Changed only" size="sm" />
        <JumpMenu v-if="sectionLinks.length > 2" :links="sectionLinks">
          <UButton size="sm" color="neutral" variant="outline" label="Sections" trailing-icon="i-lucide-chevron-down" />
        </JumpMenu>
      </template>
      <div v-if="anyWritable" class="ms-auto flex max-w-full flex-wrap justify-end gap-2">
        <UTooltip :text="`Copy settings to another item. ${copyNote}`">
          <UButton
            size="sm" color="neutral" variant="outline" icon="i-lucide-copy"
            label="Copy settings" aria-label="Copy settings" :ui="{ label: showChangedOnly ? 'hidden @sm/editor:inline' : '' }"
            @click="doCopy"
          />
        </UTooltip>
        <UButton
          v-if="canPaste(resource, item)" aria-haspopup="dialog"
          size="sm" color="neutral" variant="outline" icon="i-lucide-clipboard-paste"
          class="min-w-0 max-w-full" :ui="{ label: 'text-start whitespace-normal wrap-anywhere' }"
          :label="`Paste from ${clipboard?.title}`"
          @click="previewOpen = true"
        />
      </div>
    </div>
    <UModal v-model:open="previewOpen" :title="`Paste settings into ${title}`" :description="arc || resource.key === 'users' || resource.key === 'keypads' ? copyNote : 'Includes all applicable copied settings, even when a filter is active.'">
      <template #body>
        <DiffList v-if="plan.length" :groups="[{ key: 'preview', title, rows: plan.map(p => ({ label: fieldLabel(p.field), before: formatValue(p.field, p.before), after: formatValue(p.field, p.value), risk: p.field.risk })) }]" before-label="Current draft" after-label="After paste" />
        <p v-else>
          These settings already match.
        </p>
      </template>
      <template #footer>
        <UButton :disabled="!plan.length" icon="i-lucide-clipboard-paste" label="Stage these changes" @click="doPaste" />
      </template>
    </UModal>
    <UAlert
      v-if="reportRisk" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
      title="Check report codes with the ARC" :description="reportRisk"
    />
    <div v-if="timer" class="space-y-2 text-sm text-muted">
      <p v-if="assignment" class="flex flex-wrap items-baseline gap-x-2">
        <ULink to="/diagnostics#Outputs" class="text-primary underline underline-offset-2">
          Panel assignments
        </ULink>
        <span class="wrap-anywhere">{{ assignment }}</span>
      </p>
      <p>
        Use the panel’s 24-hour clock. Select days for each time separately.
        Choose Holidays to run that time on
        <ULink to="/settings/holidays" class="text-primary underline underline-offset-2">
          holiday dates
        </ULink> too.
      </p>
    </div>
    <template v-for="block in blocks" :key="block.key">
      <section v-if="!block.group" :id="sectionID('User type presets')" tabindex="-1" class="jump-target space-y-2">
        <h3 class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
          User type presets
        </h3>
        <p class="text-sm text-muted">
          Choose a preset to change the user options and config below. Area and door selections stay the same. Codes are changed separately.
          <span v-if="!presetMatch" class="block mt-1">These options don’t match a preset.</span>
        </p>
        <URadioGroup
          aria-label="User type presets"
          :model-value="presetMatch"
          :items="presetItems"
          variant="table"
          size="sm"
          :ui="{ label: 'text-sm', description: 'mt-0.5 text-xs leading-relaxed', item: 'px-3 py-2' }"
          @update:model-value="v => applyPreset(v as string)"
        />
      </section>
      <section v-else :id="sectionID(block.group.name)" tabindex="-1" class="jump-target" :class="timer ? 'grid gap-x-4 gap-y-4 @min-[28rem]/editor:grid-cols-[8rem_1fr]' : 'space-y-5'">
        <component :is="sectionHeading ?? 'h3'" v-if="!hideSection && block.group.name && !block.group.repeatsLabel && (groups.length > 1 || only)" class="col-span-full flex items-baseline justify-between gap-2 border-b border-default pb-1 text-sm font-semibold text-highlighted">
          <slot name="section-title" :section="block.group.name">
            {{ block.group.name }}
          </slot>
          <span v-if="block.group.shownRef" class="text-xs font-normal text-dimmed">{{ block.group.shownRef }}</span>
        </component>
        <!-- Beside the delays it draws, so changing one shows what it does. -->
        <AlarmSequence v-if="resource.key === 'areas' && block.group.name === 'Delays' && !filter && !changedOnly" :area="item.number" compact />
        <template v-for="field in block.group.fields" :key="field.key">
          <UserCode v-if="isUserCode(field)" :item="item" />
          <FieldControl
            v-else
            :field="field"
            :value="current(resource.key, item, field.key)"
            :original="item.values[field.key]"
            :values="staged"
            :saved-summary="field.key === 'function' || (resource.key === 'users' && field.key === 'type')"
            :show-status="mixed" :schedule-group="timer" :resource-key="resource.key"
            :hide-ref="!hideSection && !!block.group.ref && (groups.length > 1 || !!only)"
            :report-code="isReportList(resource.key)" :shared-risk="reportRisk"
            @change="v => stage(resource, item, title, field.key, v)"
          />
          <UAlert
            v-if="field.key === 'group' && outputType && !outputType.option && outputType.field.writable"
            color="warning" variant="subtle" icon="i-lucide-list-filter"
            :title="`Choose ${outputType.field.label.toLowerCase()}`"
            description="The stored type is outside this group’s list. Choose a valid type before sending."
          />
          <UAlert
            v-if="arc && field.key === 'dial_attempts' && staged.protocol && staged.dial_attempts === 0"
            color="warning" variant="subtle" icon="i-lucide-phone-off" title="Dialling disabled"
            description="With zero attempts the panel will not dial this ARC."
          />
          <USwitch
            v-if="field.key === 'protocol' && inactive.length" v-model="showStored"
            :label="`Show inactive settings (${inactive.length})`"
            description="Edited settings stay visible when you switch protocols."
          />
        </template>
      </section>
    </template>
    <UAccordion v-if="details.length" :items="[{ label: 'More details' }]">
      <template #body>
        <div class="space-y-5 pt-2">
          <FieldControl
            v-for="field in details"
            :key="field.key"
            :field="field"
            :value="current(resource.key, item, field.key)"
            :original="item.values[field.key]"
            :values="staged"
            :report-code="isReportList(resource.key)" :shared-risk="reportRisk"
            @change="v => stage(resource, item, title, field.key, v)"
          />
        </div>
      </template>
    </UAccordion>
    <p v-if="anyWritable && !filter" class="text-xs text-muted">
      Compare with Wintex’s factory defaults in
      <NuxtLink to="/backups" class="text-primary underline underline-offset-2">Backup and restore</NuxtLink>, then restore only the settings you choose.
    </p>
    <UEmpty
      v-if="!groups.length && !details.length"
      :icon="changedOnly || onlyChanged ? 'i-lucide-list-filter' : 'i-lucide-search-x'"
      :title="changedOnly || onlyChanged ? 'No changes in this section' : exact ? `“${filter}” does not apply to this item` : 'No matching settings'"
      :description="exact ? reason : undefined"
      variant="naked"
    />
  </div>
</template>
