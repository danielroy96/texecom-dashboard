// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: ['@nuxt/eslint', '@nuxt/ui', '@pinia/nuxt'],

  // The browser signs in to Home Assistant itself (as the dashboard does), so pages render on
  // the client. The Nitro server is still needed: it holds the gateway token, checks every API
  // call against Home Assistant, and proxies to texecom-service's gateway.
  ssr: false,

  devtools: { enabled: true },

  app: {
    head: {
      title: 'Texecom Dashboard',
      htmlAttrs: { lang: 'en-GB' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      ],
      // The sidebar's shield on the primary blue, as the documentation site has it.
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
    },
  },

  css: ['~/assets/css/main.css'],

  // The build keeps gzip and brotli copies of the scripts and styles (1.9 MB, 0.5 MB gzipped),
  // served to browsers that take them: nothing in front of the app compresses.
  nitro: {
    compressPublicAssets: true,
  },

  // Icons come from this app (the lucide set is installed), never from api.iconify.design: the
  // Content Security Policy only lets the page talk to this app and Home Assistant.
  icon: {
    provider: 'server', // with ssr: false it would otherwise be the Iconify API
    fallbackToApi: false,
  },

  // Every response: no framing, no sniffing, no referrer. The page's Content Security Policy is
  // set per response (server/plugins/csp.ts).
  routeRules: {
    '/**': {
      headers: {
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      },
    },
  },

  runtimeConfig: {
    // Server only. Set at runtime with NUXT_GATEWAY_URL, NUXT_GATEWAY_TOKEN, NUXT_HA_INTERNAL_URL.
    gatewayUrl: 'http://127.0.0.1:8710', // texecom-service's gateway API
    gatewayToken: '',
    haInternalUrl: 'http://homeassistant.local:8123', // Home Assistant as the server reaches it, to check sign-ins
    // Development only (ignored in production builds): skip the Home Assistant check, for
    // running against cmd/fake-panel with no Home Assistant around.
    devSkipAuth: false,
    // Comma-separated Home Assistant user names or IDs allowed in (NUXT_ALLOWED_USERS). Empty:
    // every Home Assistant admin.
    allowedUsers: '',
    public: {
      // Home Assistant as the browser sees it, for signing in. Must be HTTPS when the app is.
      haUrl: 'http://homeassistant.local:8123',
    },
  },

  ui: {
    // Fonts are bundled from npm (main.css), not fetched by @nuxt/fonts from a provider.
    fonts: false,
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
