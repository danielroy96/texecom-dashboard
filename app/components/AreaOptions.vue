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
  <div v-if="!resource" class="py-8 text-center text-sm text-muted">
    The panel's area options aren't known for this model.
  </div>
  <UAlert v-else-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" title="Couldn't read the area options" :description="error" />
  <div v-else-if="!item" class="flex justify-center py-8">
    <UIcon name="i-lucide-loader" class="size-6 animate-spin text-dimmed" />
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
            <span v-if="f.ref" class="text-xs font-normal text-dimmed">{{ f.ref }}</span>
          </p>
          <p v-if="f.help" class="text-sm text-muted">
            {{ f.help }}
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
