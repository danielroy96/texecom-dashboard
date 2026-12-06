<script setup lang="ts">
import type { Item } from '~/utils/types'
import { ApiError } from '~/composables/useApi'

// A user's code, write only (alarm roadmap 18): whether one is set, and setting or clearing it.
// The new code goes to the alarm service and on to the panel; nothing reads it back. As at the
// keypad, it takes the code of a user with Setup Users who has this user's areas. The engineer's
// and master's codes are only changed at a keypad.

const props = defineProps<{ item: Item }>()
const { api } = useApi()
const { info } = usePanel()
const toast = useToast()

const enabled = computed(() => info.value?.controls?.codes ?? false)
const protectedUser = computed(() => props.item.number <= 1)
const isSet = ref(Boolean(props.item.values.code))
watch(() => props.item, i => (isSet.value = Boolean(i.values.code)))

const open = ref(false)
const clearing = ref(false)
const code = ref('')
const again = ref('')
const authority = ref('')
const busy = ref(false)
const error = ref<string | null>(null)
const lockedUntil = ref(0)
const now = ref(Date.now())
const tick = setInterval(() => (now.value = Date.now()), 1000)
onBeforeUnmount(() => clearInterval(tick))
const lockedLeft = computed(() => Math.max(0, Math.ceil((lockedUntil.value - now.value) / 1000)))

function digits(v: unknown) {
  return String(v).replace(/\D/g, '').slice(0, 6)
}

function start(clear: boolean) {
  clearing.value = clear
  code.value = ''
  again.value = ''
  authority.value = ''
  error.value = null
  open.value = true
}

const ready = computed(() => /^\d{4,6}$/.test(authority.value)
  && (clearing.value || (/^\d{4,6}$/.test(code.value) && code.value === again.value)))

function explain(err: unknown): string {
  const e = err instanceof ApiError
    ? err
    : null
  switch (e?.data.code) {
    case 'wrong_code': return 'That code can\'t set up this user: it needs Setup Users and all of this user\'s areas.'
    case 'locked_out':
      lockedUntil.value = Date.now() + 1000 * Number(e.data.retry_after ?? 90)
      return 'Too many wrong codes. Wait, then try again, or use a keypad.'
    case 'six_digits': return 'Use 6 digits here. 4- and 5-digit codes are set at a keypad for now.'
    case 'in_use': return 'That code can\'t be used: it\'s another user\'s, or one starts with the other. Pick another.'
    case 'protected_user': return 'The engineer and master codes are only changed at a keypad.'
    case 'udl_busy': return 'The panel isn\'t letting us in just now (someone used a keypad). Try again in a minute.'
  }
  if (e?.status === 423)
    return 'Codes are only changed while every area is unset.'
  return (err as Error).message
}

async function send() {
  if (!ready.value)
    return
  busy.value = true
  error.value = null
  try {
    const res = await api<{ changed: boolean, set: boolean, same_layout?: boolean, stored_as?: string, layout?: string }>(`users/${props.item.number}/code`, {
      method: 'POST',
      body: {
        code: clearing.value
          ? ''
          : code.value,
        authority: authority.value,
      },
    })
    isSet.value = res.set
    open.value = false
    toast.add({
      color: 'success',
      icon: 'i-lucide-key-round',
      title: res.changed
        ? (res.set
            ? 'Code set'
            : 'Code cleared')
        : 'Nothing to change: the panel already had that',
      description: !res.changed && res.stored_as
        ? `Stored as ${res.stored_as}${res.layout
          ? `: ${res.layout}`
          : ''}${res.same_layout ? '' : ' (laid out differently from the app\'s own, left as it is)'}.`
        : res.set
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
          User code
        </p>
        <p class="text-sm text-muted">
          {{ isSet ? 'Set.' : 'Not set.' }} Never shown, here or anywhere.
        </p>
      </div>
      <div v-if="enabled && !protectedUser" class="flex gap-2">
        <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-key-round" :label="isSet ? 'Change code' : 'Set code'" @click="start(false)" />
        <UButton v-if="isSet" size="xs" color="error" variant="ghost" icon="i-lucide-x" label="Clear code" @click="start(true)" />
      </div>
    </div>
    <p v-if="protectedUser" class="text-xs text-muted">
      The engineer and master codes are only changed at a keypad.
    </p>
    <p v-else-if="!enabled" class="text-xs text-muted">
      Setting codes from the app is turned off (gateway.codes). Use a keypad: Menu, Setup Users.
    </p>

    <UModal
      v-model:open="open"
      :title="clearing ? 'Clear this user\'s code' : 'Set this user\'s code'"
      :description="clearing ? 'They won\'t be able to use a code until a new one is set.' : 'Typed here once and sent to the panel. It\'s never shown or kept anywhere else.'"
    >
      <template #body>
        <form class="space-y-3" autocomplete="off" @submit.prevent="send">
          <template v-if="!clearing">
            <UFormField label="New code" help="6 digits (4 or 5 at a keypad for now)">
              <UInput
                v-model="code"
                type="password"
                inputmode="numeric"
                autocomplete="new-password"
                maxlength="6"
                class="w-full"
                :ui="{ base: 'tracking-[0.5em] tabular-nums' }"
                @update:model-value="v => (code = digits(v))"
              />
            </UFormField>
            <UFormField label="New code again" :error="again.length >= 4 && again !== code ? 'Doesn\'t match' : undefined">
              <UInput
                v-model="again"
                type="password"
                inputmode="numeric"
                autocomplete="new-password"
                maxlength="6"
                class="w-full"
                :ui="{ base: 'tracking-[0.5em] tabular-nums' }"
                @update:model-value="v => (again = digits(v))"
              />
            </UFormField>
          </template>
          <UFormField label="Your code" help="A user with Setup Users and this user's areas, as at the keypad.">
            <UInput
              v-model="authority"
              type="password"
              inputmode="numeric"
              autocomplete="off"
              maxlength="6"
              class="w-full"
              :disabled="lockedLeft > 0"
              :ui="{ base: 'tracking-[0.5em] tabular-nums' }"
              @update:model-value="v => (authority = digits(v))"
            />
          </UFormField>
          <UAlert
            v-if="error"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            :description="lockedLeft > 0 ? `${error} (${lockedLeft} s)` : error"
          />
          <p class="text-xs text-muted">
            The alarm service checks your code against the panel's users, refuses a new code that clashes with another user's, and records only that this user's code changed and who changed it. Three wrong codes lock this out for a while.
          </p>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Cancel" @click="open = false" />
          <UButton
            :color="clearing ? 'error' : 'primary'"
            :icon="clearing ? 'i-lucide-x' : 'i-lucide-key-round'"
            :label="clearing ? 'Clear code' : 'Set code'"
            :loading="busy"
            :disabled="!ready || lockedLeft > 0"
            @click="send"
          />
        </div>
      </template>
    </UModal>
  </section>
</template>
