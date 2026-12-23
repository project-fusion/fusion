export function Example() {
  return (
    <helix-toggle-group
      default-value="styled"
      label="API reference"
      layout="even"
    >
      <helix-toggle value="headless">Headless</helix-toggle>
      <helix-toggle value="styled">Styled</helix-toggle>
    </helix-toggle-group>
  )
}
