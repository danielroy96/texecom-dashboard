<script setup lang="ts">
import type { Field, Item, Resource, Values } from '~/utils/types'

// Every field of one item (a zone, a user...), in the manual's sections, editable where the
// service allows. Edits go to the staged changes, not the panel.

const props = defineProps<{
  resource: Resource
  item: Item
  filter?: string
  /** Only these sections (a topic page's part of a panel-wide list). */
  only?: string[]
}>()
const { stage, current } = useChanges()
const { clipboard, copy, canPaste, paste } = useCopy()
const toast = useToast()
const title = computed(() => itemTitle(props.resource, props.item.number, props.item.values))
// Copying only helps when there's another one to paste onto.
const anyWritable = computed(() => !props.only && props.resource.count > 1 && props.resource.fields.some(f => f.writable && f.kind !== 'text'))

function doCopy() {
  copy(props.resource, props.item, title.value)
  toast.add({ title: `Copied ${title.value}'s settings`, description: 'Open another one and paste them. Names aren\'t copied.', icon: 'i-lucide-copy' })
}

function doPaste() {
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
const staged = computed(() => Object.fromEntries(props.resource.fields
  .map(f => [
    f.key,
    current(props.resource.key, props.item, f.key),
  ])) as Values)
// A user's code has its own control (UserCode, in the code's place), which stays current after a
// change.
const isUserCode = (f: Field) => props.resource.key === 'users' && f.key === 'code'
const shownFields = computed(() => props.resource.fields
  .filter(f => !props.only || props.only.includes(f.section ?? ''))
  .filter(f => applies(f, staged.value) && matches(f, props.filter ?? '')))
// Fields few people need (a record of what the keypad was last told) go under More, unless
// they're what was searched for. A section whose settings share one manual reference (Zone setup
// (5.1)) shows it once, by its heading, unless it only repeats the heading.
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const groups = computed(() => sections(shownFields.value.filter(f => !f.detail || props.filter)).map((g) => {
  const refs = new Set(g.fields.filter(f => !isUserCode(f)).map(f => f.ref))
  const ref = refs.size === 1 && g.fields.length > 1
    ? g.fields.find(f => !isUserCode(f))?.ref
    : undefined
  return {
    ...g,
    ref,
    shownRef: ref && !sameText(ref, g.name)
      ? ref
      : undefined,
  }
}))
const details = computed(() => props.filter
  ? []
  : shownFields.value.filter(f => f.detail))

// Presets (user types) for items that can take them: every field they set must be writable.
// The engineer and master users keep theirs (users 0 and 1).
const presets = computed(() => (props.resource.presets ?? []).filter(p => !(props.resource.key === 'users' && props.item.number <= 1)
  && Object.keys(p.values).every(k => props.resource.fields.some(f => f.key === k && f.writable))))
const presetMatch = computed(() => presets.value.find(p => Object.entries(p.values).every(([k, v]) => sameValue(staged.value[k], v)))?.name)
const presetItems = computed(() => presets.value.map(p => ({ label: p.name, description: p.help, value: p.name })))
// The type choice goes after the item's own fields (a user's name and code), just above the
// options it sets.
const blocks = computed(() => {
  const list: Array<{ key: string, group?: typeof groups.value[number] }> = groups.value.map(g => ({ key: `group-${g.name}`, group: g }))
  if (presets.value.length && !props.filter) {
    const keys = new Set(presets.value.flatMap(p => Object.keys(p.values)))
    const at = list.findIndex(b => b.group?.fields.some(f => keys.has(f.key)))
    list.splice(at < 0
      ? list.length
      : at, 0, { key: 'presets' })
  }
  return list
})
function applyPreset(name: string | undefined) {
  const p = presets.value.find(x => x.name === name)
  if (!p)
    return
  for (const [k, v] of Object.entries(p.values))
    stage(props.resource, props.item, title.value, k, v)
}
</script>

<template>
  <div class="space-y-8">
    <div v-if="anyWritable" class="flex flex-wrap justify-end gap-2">
      <UTooltip text="Copy this one's settings (not its name) to paste onto another">
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-copy"
          label="Copy settings"
          @click="doCopy"
        />
      </UTooltip>
      <UTooltip v-if="canPaste(resource, item)" text="Stage the copied settings here, for review before sending">
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-clipboard-paste"
          :label="`Paste from ${clipboard?.title}`"
          @click="doPaste"
        />
      </UTooltip>
    </div>
    <template v-for="block in blocks" :key="block.key">
      <section v-if="!block.group" class="space-y-2">
        <h3 class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
          User type
        </h3>
        <p class="text-sm text-muted">
          Sets the options below as the keypad's user type does.{{ presetMatch ? '' : ' Now: custom (its own options).' }}
        </p>
        <URadioGroup
          :model-value="presetMatch"
          :items="presetItems"
          variant="table"
          size="sm"
          :ui="{ label: 'text-sm', description: 'text-xs' }"
          @update:model-value="v => applyPreset(v as string)"
        />
      </section>
      <section v-else class="space-y-5">
        <h3 v-if="block.group.name && (groups.length > 1 || only)" class="flex items-baseline justify-between gap-2 border-b border-default pb-1 text-sm font-semibold text-highlighted">
          {{ block.group.name }}
          <span v-if="block.group.shownRef" class="text-xs font-normal text-dimmed">{{ block.group.shownRef }}</span>
        </h3>
        <template v-for="field in block.group.fields" :key="field.key">
          <UserCode v-if="isUserCode(field)" :item="item" />
          <FieldControl
            v-else
            :field="field"
            :value="current(resource.key, item, field.key)"
            :original="item.values[field.key]"
            :values="staged"
            :show-status="mixed"
            :hide-ref="!!block.group.ref && (groups.length > 1 || !!only)"
            @change="v => stage(resource, item, title, field.key, v)"
          />
        </template>
      </section>
    </template>
    <UCollapsible v-if="details.length" class="space-y-4">
      <UButton color="neutral" variant="link" size="xs" trailing-icon="i-lucide-chevron-down" label="More" class="p-0" />
      <template #content>
        <div class="space-y-5 pt-2">
          <FieldControl
            v-for="field in details"
            :key="field.key"
            :field="field"
            :value="current(resource.key, item, field.key)"
            :original="item.values[field.key]"
            :values="staged"
            @change="v => stage(resource, item, title, field.key, v)"
          />
        </div>
      </template>
    </UCollapsible>
    <p v-if="anyWritable && !filter" class="text-xs text-muted">
      Back to factory settings: compare with Wintex's default file in
      <NuxtLink to="/backups" class="text-primary">Backup and restore</NuxtLink>, then put back just what you choose.
    </p>
    <UEmpty
      v-if="!groups.length && !details.length"
      icon="i-lucide-search-x"
      :title="`No settings match “${filter}”`"
      variant="naked"
    />
  </div>
</template>
