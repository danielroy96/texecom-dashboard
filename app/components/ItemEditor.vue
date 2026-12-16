<script setup lang="ts">
import type { Item, Resource, Values } from '~/utils/types'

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
const groups = computed(() => sections(props.resource.fields
  .filter(f => !(props.resource.key === 'users' && f.key === 'code'))
  .filter(f => !props.only || props.only.includes(f.section ?? ''))
  .filter(f => applies(f, staged.value) && matches(f, props.filter ?? ''))))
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
    <p v-if="!groups.length" class="py-8 text-center text-sm text-muted">
      No settings match “{{ filter }}”.
    </p>
  </div>
</template>
