export function Example() {
  return (
    <helix-toggle-group
      default-value="system"
      label="Mode"
      marker="segmented"
    >
      <helix-toggle value="light">Light</helix-toggle>
      <helix-toggle value="dark">Dark</helix-toggle>
      <helix-toggle value="system">System</helix-toggle>
    </helix-toggle-group>
  )
}
