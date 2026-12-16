<script setup lang="ts">
import type { Item, Preset, Resource, Values } from '~/utils/types'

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
// A user's code has its own section (UserCode), which stays current after a change.
const shownFields = computed(() => props.resource.fields
  .filter(f => !(props.resource.key === 'users' && f.key === 'code'))
  .filter(f => !props.only || props.only.includes(f.section ?? ''))
  .filter(f => applies(f, staged.value) && matches(f, props.filter ?? '')))
// Fields few people need (a record of what the keypad was last told) go under More, unless
// they're what was searched for.
const groups = computed(() => sections(shownFields.value.filter(f => !f.detail || props.filter)))
const details = computed(() => props.filter
  ? []
  : shownFields.value.filter(f => f.detail))

// Presets (user types) for items that can take them: every field they set must be writable.
// The engineer and master users keep theirs (users 0 and 1).
const presets = computed(() => (props.resource.presets ?? []).filter(p => !(props.resource.key === 'users' && props.item.number <= 1)
  && Object.keys(p.values).every(k => props.resource.fields.some(f => f.key === k && f.writable))))
const presetMatch = computed(() => presets.value.find(p => Object.entries(p.values).every(([k, v]) => sameValue(staged.value[k], v)))?.name)
function applyPreset(p: Preset) {
  for (const [k, v] of Object.entries(p.values))
    stage(props.resource, props.item, title.value, k, v)
}
</script>

<template>
  <div class="space-y-8">
    <div v-if="anyWritable" class="flex flex-wrap justify-end gap-2">
      <UButton
        size="xs"
        color="neutral"
        variant="outline"
        icon="i-lucide-copy"
        label="Copy settings"
        title="Copy this one's settings (not its name) to paste onto another"
        @click="doCopy"
      />
      <UButton
        v-if="canPaste(resource, item)"
        size="xs"
        color="neutral"
        variant="outline"
        icon="i-lucide-clipboard-paste"
        :label="`Paste from ${clipboard?.title}`"
        title="Stage the copied settings here, for review before sending"
        @click="doPaste"
      />
    </div>
    <UserCode v-if="resource.key === 'users'" :item="item" />
    <section v-if="presets.length && !filter" class="space-y-2">
      <h3 class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
        User type
      </h3>
      <p class="text-sm text-muted">
        Sets the options below as the keypad's user type does. Now: {{ presetMatch ?? 'Custom (its own options)' }}.
      </p>
      <div class="grid gap-2 sm:grid-cols-2">
        <UButton
          v-for="p in presets"
          :key="p.name"
          color="neutral"
          :variant="presetMatch === p.name ? 'soft' : 'outline'"
          class="flex-col items-start text-left"
          @click="applyPreset(p)"
        >
          <span class="font-medium">{{ p.name }}</span>
          <span class="text-xs font-normal text-muted">{{ p.help }}</span>
        </UButton>
      </div>
    </section>
    <section v-for="group in groups" :key="group.name" class="space-y-5">
      <h3 v-if="group.name && (groups.length > 1 || only)" class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
        {{ group.name }}
      </h3>
      <FieldControl
        v-for="field in group.fields"
        :key="field.key"
        :field="field"
        :value="current(resource.key, item, field.key)"
        :original="item.values[field.key]"
        :show-status="mixed"
        @change="v => stage(resource, item, title, field.key, v)"
      />
    </section>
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
            @change="v => stage(resource, item, title, field.key, v)"
          />
        </div>
      </template>
    </UCollapsible>
    <p v-if="anyWritable && !filter" class="text-xs text-muted">
      Back to factory settings: compare with Wintex's default file in
      <NuxtLink to="/backups" class="text-primary">Backup and restore</NuxtLink>, then put back just what you choose.
    </p>
    <p v-if="!groups.length && !details.length" class="py-8 text-center text-sm text-muted">
      No settings match “{{ filter }}”.
    </p>
  </div>
</template>
