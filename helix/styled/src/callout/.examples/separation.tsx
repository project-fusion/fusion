export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="sm"
    >
      <helix-callout tone="info">
        <span slot="heading">Nightly exports</span>
        Exports run overnight and arrive by email.
      </helix-callout>
      <helix-callout
        separation="outlined"
        tone="info"
      >
        <span slot="heading">Archived projects</span>
        This report includes archived projects.
      </helix-callout>
      <helix-callout
        separation="plain"
        tone="info"
      >
        <span slot="heading">Tax</span>
        Prices shown exclude tax.
      </helix-callout>
    </helix-flex>
  )
}
