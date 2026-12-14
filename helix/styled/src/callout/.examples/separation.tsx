export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="sm"
    >
      <helix-callout tone="info">
        <helix-text slot="heading">Nightly exports</helix-text>
        Exports run overnight and arrive by email.
      </helix-callout>
      <helix-callout
        separation="outlined"
        tone="info"
      >
        <helix-text slot="heading">Archived projects</helix-text>
        This report includes archived projects.
      </helix-callout>
      <helix-callout
        separation="plain"
        tone="info"
      >
        <helix-text slot="heading">Tax</helix-text>
        Prices shown exclude tax.
      </helix-callout>
    </helix-flex>
  )
}
