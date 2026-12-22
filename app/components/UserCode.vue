<script setup lang="ts">
import type { Item } from '~/utils/types'

// A user's code: hidden until asked for, and setting or clearing it. As at the
// keypad, it takes the code of a user with Setup Users who has this user's areas. The engineer's
// and master's codes are only changed at a keypad.

const props = defineProps<{ item: Item }>()
const live = useLivePanel()
const { savedAt, find } = useChanges()
const userTitle = computed(() => viewFor('users').title(props.item.number, props.item.values))
const { api } = useApi()
const { info } = usePanel()
const toast = useToast()

const enabled = computed(() => info.value?.controls?.codes ?? false)
const protectedUser = computed(() => props.item.number <= 1)
// After a change, only whether one is set, until the page has read the panel again.
const saved = ref(props.item.values.code)
const isSet = computed(() => Boolean(saved.value))
watch(() => props.item, i => (saved.value = i.values.code))

const open = ref(false)
const formId = useId()
const savedAreas = computed(() => areaList(Array.isArray(props.item.values.areas)
  ? props.item.values.areas
  : undefined))
const clearing = ref(false)
const code = ref('')
const again = ref('')
const authority = ref('')
const busy = ref(false)
const error = ref<string | null>(null)
const lockout = useCodeLockout()

watch(open, (visible) => {
  if (!visible) {
    code.value = ''
    again.value = ''
    authority.value = ''
  }
})

function start(clear: boolean) {
  clearing.value = clear
  code.value = ''
  again.value = ''
  authority.value = ''
  error.value = null
  open.value = true
}

const ready = computed(() => open.value && enabled.value && !protectedUser.value && live.value && !busy.value
  && lockout.canSubmit(authority.value) && (clearing.value || (lockout.canSubmit(code.value) && code.value === again.value)))

function explain(err: unknown): string {
  lockout.note(err)
  if (lockout.left.value)
    return ''
  if (err instanceof ApiError && err.status === 423)
    return 'Codes are only changed while every area is disarmed.'
  return explainError(err, {
    wrong_code: 'That code can\'t set up this user: it needs Setup Users and all of this user\'s areas.',
  })
}

async function send() {
  if (!ready.value)
    return
  busy.value = true
  error.value = null
  try {
    const res = await api<{ changed: boolean, set: boolean }>(`users/${props.item.number}/code`, {
      method: 'POST',
      body: {
        code: clearing.value
          ? ''
          : code.value,
        authority: authority.value,
      },
    })
    saved.value = res.set
    savedAt.value = Date.now()
    open.value = false
    toast.add({
      color: 'success',
      icon: 'i-lucide-key-round',
      title: res.changed
        ? (res.set
            ? 'Code set'
            : 'Code cleared')
        : 'Nothing to change: the panel already had that',
      description: res.set
        ? 'Try it at a keypad.'
        : 'This user can no longer use a code.',
    })
  }
  catch (err) {
    error.value = explain(err)
  }
  finally {
    code.value = ''
    again.value = ''
    authority.value = ''
    busy.value = false
  }
}
</script>

<template>
  <section class="space-y-2 rounded-md border border-default p-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <p class="text-sm font-medium text-highlighted">
          User code · Changes immediately
        </p>
        <div class="text-sm text-muted">
          <SecretValue v-if="isSet" :value="saved" label="user code" />
          <template v-else>
            No code set.
          </template>
        </div>
      </div>
      <div v-if="enabled && !protectedUser" class="flex flex-wrap gap-2">
        <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-key-round" :label="isSet ? 'Change code now' : 'Set code now'" :disabled="!live" @click="start(false)" />
        <UButton v-if="isSet" size="xs" color="error" variant="ghost" icon="i-lucide-eraser" label="Clear code now" :disabled="!live" @click="start(true)" />
      </div>
    </div>
    <p v-if="protectedUser" class="text-xs text-muted">
      The engineer and master codes are only changed at a keypad.
    </p>
    <p v-else-if="!enabled" class="text-xs text-muted">
      Setting codes from this app is turned off in the alarm service's settings. Use a keypad: Menu, Setup Users.
    </p>

    <UModal
      v-model:open="open" :dismissible="!busy" :close="!busy"
      :title="clearing ? 'Clear user code' : isSet ? 'Change user code' : 'Set user code'"
      :description="clearing ? 'This user won’t be able to use a code until a new one is set.' : 'Enter the new code twice. It takes effect immediately.'"
    >
      <template #body>
        <p class="font-semibold wrap-anywhere">
          {{ userTitle }}
        </p>
        <p class="mb-3 text-sm">
          Saved access · {{ item.values.type }} · {{ savedAreas }}
        </p>
        <UAlert v-if="find('users', item.number)" title="Pending access changes do not apply until sent." color="warning" icon="i-lucide-triangle-alert" class="mb-3" />
        <form :id="formId" class="space-y-3" autocomplete="off" @submit.prevent="send">
          <template v-if="!clearing">
            <UFormField label="New code" hint="4 to 6 digits">
              <CodeInput v-model="code" :disabled="busy" new-code autofocus />
            </UFormField>
            <UFormField label="Confirm new code" :error="again.length >= 4 && again !== code ? 'Codes don’t match' : undefined">
              <CodeInput v-model="again" :disabled="busy" new-code />
            </UFormField>
          </template>
          <UFormField label="Your code" hint="4 to 6 digits" help="Requires Setup Users and access to all of this user’s areas.">
            <CodeInput v-model="authority" :disabled="busy" :autofocus="clearing" />
          </UFormField>
          <UAlert v-if="!live" color="warning" variant="subtle" icon="i-lucide-unplug" title="Waiting for current panel status" />
          <UAlert
            v-else-if="error"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            :description="error"
          />
          <p class="text-xs text-muted">
            The alarm service records who changed the code. Codes are never logged. Three incorrect attempts temporarily lock code entry.
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" :disabled="busy" @click="open = false" />
          <UButton
            type="submit" :form="formId"
            :color="clearing ? 'error' : 'primary'"
            :icon="clearing ? 'i-lucide-eraser' : 'i-lucide-key-round'"
            :label="clearing ? 'Clear code now' : 'Set code now'"
            :loading="busy"
            :disabled="!ready"
          />
        </div>
      </template>
    </UModal>
  </section>
</template>
