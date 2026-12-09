export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="sm"
    >
      <helix-callout
        data-density="sm"
        tone="info"
      >
        Two-factor sign-in is on for this workspace.
      </helix-callout>
      <helix-callout tone="info">Backups run every night at 2:00.</helix-callout>
      <helix-callout
        data-density="lg"
        tone="info"
      >
        Your trial ends in 5 days.
      </helix-callout>
    </helix-flex>
  )
}
