import { useEffect, useRef } from 'react'

export function Example() {
  const overlay = useRef<HTMLElementTagNameMap['helix-shortcut-overlay']>(null)

  /* Opened once at first, a frame after each Kbd has written its shortcut, so
     the list is in the picture. */
  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => overlay.current?.showSheet()))
  }, [])

  return (
    <>
      <helix-toolbar label="Document">
        <helix-button id="sheet-save">Save</helix-button>
        <helix-button id="sheet-share">Share</helix-button>
        <helix-button onClick={() => overlay.current?.showSheet()}>Keyboard shortcuts</helix-button>
      </helix-toolbar>

      {/* Each Kbd gives its control the shortcut, which the overlay reads. */}
      <helix-kbd
        activate="click"
        for="sheet-save"
        hidden
        keys="mod+s"
        within="document"
      />
      <helix-kbd
        activate="click"
        for="sheet-share"
        hidden
        keys="mod+shift+s"
        within="document"
      />

      <helix-shortcut-overlay
        ref={overlay}
        sheet-keys="mod+/"
      />
    </>
  )
}
