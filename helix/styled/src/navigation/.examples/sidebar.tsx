import './sidebar.css'

export function Example() {
  return (
    <helix-flex
      align-items="start"
      gap="lg"
    >
      <helix-navigation
        className="sidebar"
        label="Workspace"
        orientation="vertical"
      >
        <helix-navigation-item
          current="page"
          href="#home"
        >
          <helix-icon
            name="house"
            slot="start"
          ></helix-icon>
          Home
          <helix-kbd
            keys="1"
            slot="end"
          ></helix-kbd>
        </helix-navigation-item>
        <helix-navigation-item href="#inbox">
          <helix-icon
            name="tray"
            slot="start"
          ></helix-icon>
          Inbox
          <helix-badge
            label="3 waiting"
            placement="inline"
            slot="end"
            value="3"
          ></helix-badge>
        </helix-navigation-item>
        <helix-navigation-item href="#work">
          <helix-icon
            name="stack"
            slot="start"
          ></helix-icon>
          Work in Progress Across Every Team
          <helix-kbd
            keys="3"
            slot="end"
          ></helix-kbd>
        </helix-navigation-item>
      </helix-navigation>

      <helix-navigation
        collapsed
        label="Workspace, collapsed"
        orientation="vertical"
      >
        <helix-tooltip
          content="Home"
          placement="right"
        >
          <helix-navigation-item
            current="page"
            href="#home"
          >
            <helix-icon
              name="house"
              slot="start"
            ></helix-icon>
            Home
          </helix-navigation-item>
        </helix-tooltip>
        <helix-tooltip
          content="Inbox"
          placement="right"
        >
          <helix-navigation-item href="#inbox">
            <helix-icon
              name="tray"
              slot="start"
            ></helix-icon>
            Inbox
            <helix-badge
              label="3 waiting"
              placement="inline"
              slot="end"
              value="3"
            ></helix-badge>
          </helix-navigation-item>
        </helix-tooltip>
        <helix-tooltip
          content="Work"
          placement="right"
        >
          <helix-navigation-item href="#work">
            <helix-icon
              name="stack"
              slot="start"
            ></helix-icon>
            Work
          </helix-navigation-item>
        </helix-tooltip>
      </helix-navigation>
    </helix-flex>
  )
}
