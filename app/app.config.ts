// Long item names should wrap beside the close button, including in paste previews.
const dialog = {
  slots: {
    header: 'shrink-0 short:min-h-0 short:py-2',
    wrapper: 'min-w-0 wrap-anywhere',
    body: 'short:py-3',
    footer: 'shrink-0 short:py-2',
    close: 'static ms-auto -me-1 -my-1 shrink-0 self-start',
  },
}

export default defineAppConfig({
  ui: {
    // Let a short panel scroll past complete notices. UAlert clips its overflow.
    alert: {
      slots: {
        root: 'shrink-0',
        description: 'wrap-anywhere',
      },
    },
    // Inactive actions should look distinct from actions ready to send.
    // Keep the action colour and spinner while a request is under way.
    button: {
      compoundVariants: [
        // Keep white button labels legible on light surfaces during hover and press.
        {
          color: 'primary',
          variant: 'solid',
          class: { base: 'hover:bg-primary/90 active:bg-primary/90' },
        },
        {
          variant: 'solid',
          loading: false,
          class: {
            base: [
              'disabled:bg-elevated disabled:text-muted disabled:ring disabled:ring-inset disabled:ring-default disabled:opacity-100',
              'aria-disabled:bg-elevated aria-disabled:text-muted aria-disabled:ring aria-disabled:ring-inset aria-disabled:ring-default aria-disabled:opacity-100',
            ],
          },
        },
      ],
    },
    popover: {
      slots: {
        content: 'max-h-(--reka-popover-content-available-height) overflow-y-auto overscroll-contain',
      },
    },
    modal: {
      slots: { ...dialog.slots, content: 'short:max-h-[calc(100dvh-1rem)]' },
    },
    slideover: dialog,
    table: {
      slots: {
        // An empty result belongs to the viewport even when the headers scroll sideways.
        root: '@container/table',
        empty: '[&>*]:sticky [&>*]:start-0 [&>*]:w-[100cqi]',
      },
      variants: {
        pinned: {
          true: {
            th: 'bg-default',
            td: 'bg-default group-hover/row:bg-elevated group-data-[selected=true]/row:bg-elevated',
          },
        },
      },
    },
    colors: {
      primary: 'blue',
      // An armed area: its own colour, apart from the blue of buttons and links.
      secondary: 'purple',
      neutral: 'slate',
    },
  },
})
