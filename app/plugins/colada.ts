import { PiniaColada } from '@pinia/colada'

// Pinia Colada keeps what's been read from the panel (useConfig), so a page shows the last read
// at once and checks the panel behind it. After @pinia/nuxt's own plugin, which installs Pinia.

export default defineNuxtPlugin({
  name: 'pinia-colada',
  dependsOn: ['pinia'],
  setup(nuxtApp) {
    nuxtApp.vueApp.use(PiniaColada, {
      queryOptions: {
        // Read again when a page opens if the last read is older than this. texecom-service
        // keeps its own cache of the panel's memory, so a read again is quick unless that has
        // expired too.
        staleTime: 15_000,
        // Kept this long after the last page using it closes (and always cleared on sign-out).
        gcTime: 30 * 60_000,
        // Not on every glance at the wall tablet: each read may ask the panel over UDL.
        refetchOnWindowFocus: false,
      },
    })
  },
})
