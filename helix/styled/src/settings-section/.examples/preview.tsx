export function Example() {
  return (
    <div>
      <helix-settings-section
        description="Shown to everyone in the workspace and on invitations."
        heading="Name"
      >
        <helix-input
          label="Workspace name"
          value="Fusion Demo"
        />
      </helix-settings-section>
      <helix-settings-section
        description="Where people find the workspace."
        heading="Address"
      >
        <helix-input
          label="Workspace address"
          value="fusion-demo"
        />
      </helix-settings-section>
    </div>
  )
}
