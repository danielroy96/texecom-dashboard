<script setup lang="ts">
const auth = useAuth()
const forbidden = computed(() => auth.status.value === 'forbidden')
</script>

<template>
  <UCard class="w-full max-w-md" :ui="{ body: 'short:py-3' }">
    <UAuthForm
      :as="{ title: 'h1' }" title="Texecom Dashboard" icon="i-lucide-shield"
      description="Use a Home Assistant admin account."
      :ui="{
        root: 'space-y-5 short:space-y-3',
        leading: 'mx-auto flex size-12 items-center justify-center rounded-xl bg-primary/10 short:hidden',
        leadingIcon: 'size-7 text-primary',
        description: 'text-sm',
        footer: 'space-y-2 text-xs wrap-anywhere',
      }"
    >
      <template #providers>
        <UAlert
          v-if="forbidden" color="warning" variant="subtle" icon="i-lucide-user-x"
          title="Access denied" description="This account doesn’t have access to Texecom Dashboard."
        />
        <UAlert
          v-else-if="auth.error.value" color="error" variant="subtle" icon="i-lucide-triangle-alert"
          title="Couldn't sign in" :description="auth.error.value"
        />
        <UButton
          v-if="forbidden" block loading-auto size="lg" color="neutral"
          icon="i-lucide-log-out" label="Use another account" @click="auth.signOut"
        />
        <UButton
          v-else block loading-auto size="lg" icon="i-lucide-log-in"
          label="Sign in with Home Assistant" :ui="{ label: 'whitespace-normal text-balance' }" @click="auth.signIn"
        />
      </template>
      <template #footer>
        <p>{{ auth.hassUrl }}</p>
        <p v-if="!forbidden" class="text-balance">
          This device stays signed in until you sign out.
        </p>
      </template>
    </UAuthForm>
  </UCard>
</template>
