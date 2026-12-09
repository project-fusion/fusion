export function Example() {
  return (
    <helix-navigation label="Main">
      <helix-navigation-item href="#overview">Overview</helix-navigation-item>
      <helix-megamenu label="Products">
        <div data-megamenu-group>
          <helix-text
            as="h3"
            data-megamenu-heading
            scale="title"
          >
            Work
          </helix-text>
          <helix-megamenu-item href="#projects">
            <helix-icon
              name="cube"
              slot="icon"
            ></helix-icon>
            Projects
            <span slot="description">Plan and track work across teams.</span>
          </helix-megamenu-item>
          <helix-megamenu-item href="#documents">
            <helix-icon
              name="palette"
              slot="icon"
            ></helix-icon>
            Documents
            <span slot="description">Write, edit, and share files.</span>
          </helix-megamenu-item>
        </div>
        <div data-megamenu-group>
          <helix-text
            as="h3"
            data-megamenu-heading
            scale="title"
          >
            Insights
          </helix-text>
          <helix-megamenu-item href="#reports">Reports</helix-megamenu-item>
          <helix-megamenu-item href="#dashboards">Dashboards</helix-megamenu-item>
        </div>
      </helix-megamenu>
      <helix-navigation-item href="#pricing">Pricing</helix-navigation-item>
    </helix-navigation>
  )
}
