// Long item names should wrap beside the close button, including in paste previews.
const dialog = {
  slots: {
    wrapper: 'min-w-0 wrap-anywhere',
    close: 'static ms-auto -me-1 -my-1 shrink-0 self-start',
  },
}

export default defineAppConfig({
  ui: {
    modal: dialog,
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
