// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui'],

  // The browser signs in to Home Assistant itself (as the dashboard does), so pages render on
  // the client. The Nitro server is still needed: it holds the gateway token, checks every API
  // call against Home Assistant, and proxies to texecom-service's gateway.
  ssr: false,

  devtools: { enabled: true },

  app: {
    head: {
      title: 'Alarm',
      htmlAttrs: { lang: 'en-GB' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      ],
      link: [
        { rel: 'icon', href: '/favicon.ico' },
      ],
    },
  },

  css: ['~/assets/css/main.css'],

  runtimeConfig: {
    // Server only. Set at runtime with NUXT_GATEWAY_URL, NUXT_GATEWAY_TOKEN, NUXT_HA_INTERNAL_URL.
    gatewayUrl: 'http://127.0.0.1:8710', // texecom-service's gateway API
    gatewayToken: '',
    haInternalUrl: 'http://192.168.0.11', // Home Assistant as the server reaches it, to check sign-ins
    // Development only (ignored in production builds): skip the Home Assistant check, for
    // running against cmd/fake-panel with no Home Assistant around.
    devSkipAuth: false,
    public: {
      // Home Assistant as the browser sees it, for signing in. Must be HTTPS when the app is.
      haUrl: 'http://192.168.0.11',
    },
  },

  ui: {
    eslint: {
      rules: {
        'no-unknown-classes': 'error',
        'no-conflicting-classes': 'error',
      },
    },
  },

  compatibilityDate: '2026-06-30',

  eslint: {
    // antfu's config does the formatting and base rules; @nuxt/eslint adds the Nuxt-aware bits.
    config: { standalone: false },
  },
})
