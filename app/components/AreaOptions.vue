<script setup lang="ts">
import type { Field, Item, Resource } from '~/utils/types'

// One area's Area options: the panel keeps each option as a list of areas (the keypad's Area
// options menu shows one option and every area), so here each option is a switch for this area
// alone. A change stages the option's whole list, with this area added or taken out.

const props = defineProps<{ area: number }>()
const { schema } = usePanel()
const { api } = useApi()
const { stage, current, savedAt } = useChanges()

const resource = computed<Resource | undefined>(() => schema.value?.resources.find(r => r.key === 'area_options'))
const item = ref<Item | null>(null)
const error = ref<string | null>(null)

async function load(fresh = false) {
  if (!resource.value)
    return
  try {
    item.value = (await api<{ items: Item[] }>(`config/area_options${fresh ? '?fresh=1' : ''}`)).items[0] ?? null
    error.value = null
  }
  catch (err) {
    error.value = explainError(err)
  }
}
watch(resource, () => load(), { immediate: true })
watch(savedAt, () => load(true))

const groups = computed(() => sections(resource.value?.fields ?? []))

function on(f: Field) {
  const v = item.value
    ? current('area_options', item.value, f.key)
    : undefined
  return Array.isArray(v) && v.includes(props.area)
}
function changed(f: Field) {
  const was = item.value?.values[f.key]
  return item.value !== null && on(f) !== (Array.isArray(was) && was.includes(props.area))
}
function toggle(f: Field, value: boolean) {
  if (!item.value || !resource.value)
    return
  const list = (current('area_options', item.value, f.key) as number[] | undefined) ?? []
  const next = value
    ? [
        ...new Set([...list, props.area]),
      ].sort((a, b) => a - b)
    : list.filter(n => n !== props.area)
  stage(resource.value, item.value, 'Area options', f.key, next)
}
</script>

<template>
  <UEmpty v-if="!resource" icon="i-lucide-sliders-horizontal" title="The panel's Area options aren't known for this model" variant="naked" />
  <UAlert v-else-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the area options" :description="error" />
  <div v-else-if="!item" class="space-y-4">
    <USkeleton v-for="n in 5" :key="n" class="h-10" />
  </div>
  <div v-else class="space-y-8">
    <section v-for="group in groups" :key="group.name" class="space-y-4">
      <h3 class="border-b border-default pb-1 text-sm font-semibold text-highlighted">
        {{ group.name }}
      </h3>
      <div v-for="f in group.fields" :key="f.key" class="flex items-start justify-between gap-4">
        <div class="min-w-0">
          <p class="flex flex-wrap items-center gap-x-2 text-sm font-medium text-default">
            {{ f.label }}
            <UBadge v-if="changed(f)" color="warning" variant="subtle" size="sm" label="Changed" />
            <UTooltip v-if="f.writable && f.risk" :text="f.risk">
              <UBadge color="warning" variant="outline" size="sm" icon="i-lucide-triangle-alert" label="Risky" />
            </UTooltip>
            <span v-if="f.ref && f.ref.trim().toLowerCase() !== f.label.trim().toLowerCase()" class="text-xs font-normal text-dimmed">{{ f.ref }}</span>
          </p>
          <p v-if="f.help" class="text-sm text-muted">
            {{ f.help }}
          </p>
          <p v-if="f.writable && f.risk" class="text-xs text-warning">
            {{ f.risk }}
          </p>
        </div>
        <USwitch
          :model-value="on(f)"
          :disabled="!f.writable"
          :aria-label="f.label"
          @update:model-value="v => toggle(f, v)"
        />
      </div>
    </section>
  </div>
</template>
