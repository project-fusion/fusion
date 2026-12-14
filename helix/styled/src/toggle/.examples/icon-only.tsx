export function Example() {
  return (
    <helix-toggle-group
      default-value="system"
      label="Mode"
    >
      <helix-toggle
        aria-label="Light"
        value="light"
      >
        <helix-icon name="sun"></helix-icon>
      </helix-toggle>
      <helix-toggle
        aria-label="Dark"
        value="dark"
      >
        <helix-icon name="moon"></helix-icon>
      </helix-toggle>
      <helix-toggle
        aria-label="System"
        value="system"
      >
        <helix-icon name="monitor"></helix-icon>
      </helix-toggle>
    </helix-toggle-group>
  )
}
