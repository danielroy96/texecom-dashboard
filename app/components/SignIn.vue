<script setup lang="ts">
const auth = useAuth()
</script>

<template>
  <div class="mx-auto flex max-w-md flex-col items-center gap-6 py-16 text-center">
    <UIcon name="i-lucide-shield" class="size-12 text-primary" />
    <div class="space-y-2">
      <h1 class="text-2xl font-semibold text-highlighted">
        Alarm settings
      </h1>
      <p class="text-muted">
        Sign in with a Home Assistant admin account. This device stays signed in until you sign out.
      </p>
    </div>
    <UAlert
      v-if="auth.status.value === 'forbidden'"
      color="warning"
      variant="subtle"
      icon="i-lucide-user-x"
      title="Admins only"
      :description="`${auth.user.value?.name ?? 'This account'} isn't a Home Assistant admin. Sign in with an admin account.`"
      class="text-left"
    />
    <UAlert
      v-else-if="auth.error.value"
      color="error"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      title="Couldn't sign in"
      :description="auth.error.value"
      class="text-left"
    />
    <UButton v-if="auth.status.value === 'forbidden'" size="xl" color="neutral" icon="i-lucide-log-out" label="Sign out" @click="auth.signOut()" />
    <UButton v-else size="xl" icon="i-lucide-log-in" label="Sign in with Home Assistant" @click="auth.signIn()" />
    <p class="text-xs text-dimmed">
      {{ auth.hassUrl }}
    </p>
  </div>
</template>
