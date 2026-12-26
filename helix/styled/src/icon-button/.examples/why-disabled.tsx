export function Example() {
  return (
    <>
      <helix-icon-button
        aria-describedby="undo-tip"
        disabled
        focusable-when-disabled
        id="undo"
        label="Undo"
      >
        <helix-icon name="arrow-counter-clockwise"></helix-icon>
      </helix-icon-button>
      <helix-tooltip
        content="Nothing to undo"
        for="undo"
        id="undo-tip"
      ></helix-tooltip>
    </>
  )
}
