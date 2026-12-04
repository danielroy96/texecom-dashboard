<script setup lang="ts">
// A 16 x 2 character LCD like the Premier Elite keypads': each character a 5 x 8 grid of dots,
// drawn from the HD44780's own font (FONT_A00) with the module's real dot pitch, unlit dots
// faintly visible as on the glass. It's a physical thing, so it looks the same in light and dark
// mode.

const props = defineProps<{
  /** The screen's 32 bytes in hex (from the panel), drawn exactly. */
  raw?: string | null
  /** Text, when there are no raw bytes. */
  lines?: [string, string] | null
  /** Dim the backlight (no screen yet, or the keypad isn't answering). */
  dim?: boolean
}>()

const COLS = 16
const ROWS = 2
// The module's geometry, in mm: dot size and pitch, then character pitch.
const DOT_W = 0.55
const DOT_H = 0.65
const PITCH_X = 0.6
const PITCH_Y = 0.7
const CHAR_X = 3.55
const CHAR_Y = 5.95
const WIDTH = (COLS - 1) * CHAR_X + 5 * PITCH_X
const HEIGHT = (ROWS - 1) * CHAR_Y + 8 * PITCH_Y

const codes = computed<number[]>(() => {
  if (props.raw && props.raw.length === COLS * ROWS * 2)
    return Array.from({ length: COLS * ROWS }, (_, i) => Number.parseInt(props.raw!.slice(2 * i, 2 * i + 2), 16))
  const text = (props.lines ?? ['', '']).map(l => l.padEnd(COLS).slice(0, COLS)).join('')
  return Array.from(text, ch => ch.charCodeAt(0) & 0xFF)
})

function dot(x: number, y: number) {
  return `M${x.toFixed(2)} ${y.toFixed(2)}h${DOT_W}v${DOT_H}h-${DOT_W}Z`
}

// Two paths: every dot on the glass, and the ones that are lit. Codes 0-7 are the display's
// own user-defined characters, which we can't see, so they're left blank.
const paths = computed(() => {
  const all: string[] = []
  const lit: string[] = []
  codes.value.forEach((code, i) => {
    const cx = (i % COLS) * CHAR_X
    const cy = Math.floor(i / COLS) * CHAR_Y
    for (let py = 0; py < 8; py++) {
      const row = code < 8
        ? 0
        : FONT_A00[code * 8 + py]!
      for (let px = 0; px < 5; px++) {
        const d = dot(cx + px * PITCH_X, cy + py * PITCH_Y)
        all.push(d)
        if (row & (1 << px))
          lit.push(d)
      }
    }
  })
  return {
    all: all.join(''),
    lit: lit.join(''),
  }
})

const label = computed(() => {
  const text = String.fromCharCode(...codes.value)
  const lines = [
    text.slice(0, COLS),
    text.slice(COLS),
  ].map(l => l.trim()).filter(Boolean)
  return lines.join(', ') || 'Blank'
})

const glass = computed(() => ({
  background: props.dim
    ? 'linear-gradient(180deg, #161c4a 0%, #10153a 100%)'
    : 'linear-gradient(180deg, #2b3cf2 0%, #2233e0 55%, #1a29c4 100%)',
  boxShadow: 'inset 0 2px 6px rgb(0 0 0 / 0.45), inset 0 0 0 1px rgb(0 0 0 / 0.35)',
  transition: 'background 300ms',
}))
const glowId = useId()
</script>

<template>
  <div class="flex size-full items-center justify-center rounded-sm" :style="glass">
    <svg
      :viewBox="`-0.2 -0.2 ${WIDTH + 0.4} ${HEIGHT + 0.4}`"
      class="block h-[78%] w-[94%]"
      role="img"
      :aria-label="`Keypad screen: ${label}`"
    >
      <defs>
        <filter :id="glowId" x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation="0.18" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <path :d="paths.all" fill="rgb(255 255 255 / 0.06)" />
      <path
        :d="paths.lit"
        :fill="dim ? 'rgb(200 212 255 / 0.3)' : '#e4ebff'"
        :filter="dim ? undefined : `url(#${glowId})`"
      />
    </svg>
  </div>
</template>
