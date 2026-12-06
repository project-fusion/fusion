import './preview.css'

export function Example() {
  return (
    <helix-headless-stage presentation="auto">
      {/* Put your canvas here, such as a map or a graph. */}
      <div className="stand-in"></div>

      <helix-headless-stage-panel
        label="Tools"
        slot="top-start"
      >
        <helix-headless-toolbar label="Tools">
          <helix-headless-icon-button label="Pan">
            <helix-headless-icon name="hand-palm"></helix-headless-icon>
          </helix-headless-icon-button>
          <helix-headless-icon-button label="Draw an area">
            <helix-headless-icon name="polygon"></helix-headless-icon>
          </helix-headless-icon-button>
          <helix-headless-icon-button label="Draw a route">
            <helix-headless-icon name="path"></helix-headless-icon>
          </helix-headless-icon-button>
        </helix-headless-toolbar>
      </helix-headless-stage-panel>

      <helix-headless-stage-panel
        label="Layers"
        slot="start"
      >
        <h2>Layers</h2>
        <helix-headless-checkbox
          default-checked
          label="Roads"
        ></helix-headless-checkbox>
        <helix-headless-checkbox
          default-checked
          label="Rivers"
        ></helix-headless-checkbox>
        <helix-headless-checkbox label="Buildings"></helix-headless-checkbox>
      </helix-headless-stage-panel>

      <helix-headless-stage-panel
        label="Status"
        slot="bottom"
      >
        <span className="status">14 vehicles, updated 2 minutes ago</span>
      </helix-headless-stage-panel>

      <helix-headless-stage-panel
        label="Key"
        slot="bottom-end"
      >
        <ul className="key">
          <li>
            <span className="swatch on-time"></span>On time
          </li>
          <li>
            <span className="swatch late"></span>Late
          </li>
        </ul>
      </helix-headless-stage-panel>
    </helix-headless-stage>
  )
}
