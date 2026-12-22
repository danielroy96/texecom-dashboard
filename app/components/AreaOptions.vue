<script setup lang="ts">
import type { Field, Item, Resource } from '~/utils/types'

// One area's Area options: the panel keeps each option as a list of areas (the keypad's Area
// options menu shows one option and every area), so here each option is a switch for this area
// alone. A change stages the option's whole list, with this area added or taken out.

const props = defineProps<{ area: number }>()
const { schema } = usePanel()
const { stage, current } = useChanges()

const resource = computed<Resource | undefined>(() => schema.value?.resources.find(r => r.key === 'area_options'))
// The shared read (useConfig): the last one shows at once, read again behind it when it's old.
const { items, error: readError } = useConfigItems(() => resource.value ? 'area_options' : undefined)
const item = computed<Item | null>(() => items.value[0] ?? null)
const error = computed(() => readError.value
  ? explainError(readError.value)
  : null)

const search = ref('')
const changedOnly = ref(false)
const groups = computed(() => sections((resource.value?.fields ?? [])
  .filter(f => matches(f, search.value) && (!changedOnly.value || on(f) !== original(f)))))
const sectionID = (name: string) => `area-${props.area}-options-${encodeURIComponent(name)}`
const sectionLinks = computed(() => groups.value.filter(g => g.name).map(g => ({
  label: g.name,
  target: sectionID(g.name),
})))

function on(f: Field) {
  const v = item.value
    ? current('area_options', item.value, f.key)
    : undefined
  return Array.isArray(v) && v.includes(props.area)
}
function original(f: Field) {
  const saved = item.value?.values[f.key]
  return Array.isArray(saved) && saved.includes(props.area)
}
function toggle(f: Field, value: boolean) {
  if (!item.value || !resource.value)
    return
  const next = toggleFlag(current('area_options', item.value, f.key), props.area, value)
  stage(resource.value, item.value, 'Area options', f.key, next)
}
</script>

<template>
  <UEmpty v-if="!resource" :icon="viewFor('area_options').icon" title="The panel's Area options aren't known for this model" variant="naked" />
  <UAlert v-else-if="error && !item" color="error" variant="subtle" icon="i-lucide-circle-x" title="Couldn't read the area options" :description="error" />
  <div v-else-if="!item" class="space-y-4">
    <USkeleton v-for="n in 5" :key="n" class="h-10" />
  </div>
  <div v-else class="space-y-6">
    <div class="flex flex-wrap items-center gap-2">
      <FilterInput v-model="search" label="Find an area option" />
      <USwitch v-model="changedOnly" label="Changed only" size="sm" />
      <JumpMenu v-if="sectionLinks.length > 2" :links="sectionLinks">
        <UButton size="sm" color="neutral" variant="outline" label="Sections" trailing-icon="i-lucide-chevron-down" />
      </JumpMenu>
    </div>
    <UEmpty
      v-if="!groups.length" :icon="search ? 'i-lucide-search-x' : 'i-lucide-list-filter'"
      :title="search ? 'No matching area options' : 'No changes to this area’s options'" variant="naked"
    >
      <template #actions>
        <UButton v-if="search" label="Reset search" color="neutral" variant="outline" size="sm" @click="search = ''" />
        <UButton v-if="changedOnly" label="Include unchanged" color="neutral" variant="outline" size="sm" @click="changedOnly = false" />
      </template>
    </UEmpty>
    <section v-for="group in groups" :id="sectionID(group.name)" :key="group.name" tabindex="-1" class="jump-target space-y-4">
      <h3 class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
        {{ group.name }}
      </h3>
      <!-- Present this area's membership as a switch. Always stage against
           the original bitmask, including changes to other areas. -->
      <FieldControl
        v-for="f in group.fields"
        :key="f.key"
        :field="{ ...f, kind: 'bool' }"
        :value="on(f)"
        :original="original(f)"
        @change="v => toggle(f, v === true)"
      />
    </section>
  </div>
</template>
