import './arrow.css'

export function Example() {
  return (
    <helix-headless-popover
      arrow
      default-open
      label="Project details"
    >
      <helix-headless-button slot="trigger">Project details</helix-headless-button>
      <p>The project has 12 members and 48 files.</p>
    </helix-headless-popover>
  )
}
