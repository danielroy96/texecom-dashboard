<script setup lang="ts">
// A single user code authorises disarming, omitting or reinstating. Keep the dialog
// on the original action until the panel responds, including when submitted by Enter.
const props = defineProps<{
  open: boolean
  title: string
  description: string
  label: string
  icon: string
  unavailable?: string
  send: (code: string) => Promise<void>
  explain: (err: unknown) => string
}>()
const emit = defineEmits<{ close: [] }>()
const formId = useId()
const code = ref('')
const busy = ref(false)
const error = ref('')
const live = useLivePanel()
const lockout = useCodeLockout()
const ready = computed(() => props.open && !busy.value && live.value && !props.unavailable && lockout.canSubmit(code.value))

watch(() => props.open, () => {
  code.value = ''
  error.value = ''
})

async function submit() {
  if (!ready.value)
    return
  error.value = ''
  busy.value = true
  try {
    await props.send(code.value)
    emit('close')
  }
  catch (err) {
    lockout.note(err)
    if (!lockout.left.value)
      error.value = props.explain(err)
  }
  finally {
    code.value = ''
    busy.value = false
  }
}
</script>

<template>
  <UModal
    :open="open" :title="title" :description="description" :dismissible="!busy" :close="!busy"
    @update:open="v => { if (!v && !busy) emit('close') }"
  >
    <template #body>
      <form :id="formId" class="space-y-3" autocomplete="off" @submit.prevent="submit">
        <UFormField label="User code" hint="4 to 6 digits">
          <CodeInput v-model="code" :disabled="busy || !!unavailable || !live" autofocus />
        </UFormField>
        <UAlert
          v-if="!busy && (!live || unavailable)" color="warning" variant="subtle" :icon="live ? 'i-lucide-triangle-alert' : 'i-lucide-unplug'"
          :title="!live ? 'Waiting for current panel status' : unavailable"
        />
        <UAlert v-else-if="error" color="error" variant="subtle" icon="i-lucide-circle-x" :description="error" />
        <p class="text-xs text-muted">
          The alarm service checks your code against the panel’s users. Three incorrect codes temporarily lock code entry in the app.
        </p>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Cancel" :disabled="busy" @click="emit('close')" />
        <UButton type="submit" :form="formId" :icon="icon" :label="label" :loading="busy" :disabled="!ready" />
      </div>
    </template>
  </UModal>
</template>
