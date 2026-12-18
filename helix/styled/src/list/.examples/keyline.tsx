import './keyline.css'

const rows = [
  { name: 'api', region: 'eu-central-1' },
  { name: 'web', region: 'us-east-1' },
]

export function Example() {
  return (
    <section
      className="pane"
      data-keyline
    >
      <helix-text
        as="h2"
        scale="subheading"
      >
        Inbox
      </helix-text>
      <helix-toggle-group
        bleed
        default-value="waiting"
        label="Show"
        marker="segmented"
      >
        <helix-toggle value="waiting">Waiting on You</helix-toggle>
        <helix-toggle value="done">Done</helix-toggle>
      </helix-toggle-group>
      <helix-list
        bleed
        label="Requests"
        selection-mode="single"
        value="about"
      >
        <helix-list-item value="about">
          Approve the About page intro
          <span slot="description">Folio</span>
        </helix-list-item>
        <helix-list-item value="branch">
          Choose a branch to deploy
          <span slot="description">Workbench</span>
        </helix-list-item>
      </helix-list>
      <helix-data-table
        default-selected="web"
        label="Services"
        row-key="name"
        rows={rows}
        selectable
      >
        <helix-table-column field="name">Name</helix-table-column>
        <helix-table-column field="region">Region</helix-table-column>
      </helix-data-table>
      <helix-button
        bleed
        emphasis="ghost"
      >
        Show Archived
      </helix-button>
    </section>
  )
}
