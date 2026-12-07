import './preview.css'

export function Example() {
  return (
    <helix-stage>
      {/* Put your canvas here, such as a Map with fill, a Graph, or a Canvas. */}
      <div className="stand-in"></div>

      <helix-stage-panel
        label="Tools"
        slot="top-start"
      >
        <helix-toolbar label="Tools">
          <helix-icon-button label="Pan">
            <helix-icon name="hand-palm"></helix-icon>
          </helix-icon-button>
          <helix-icon-button label="Draw an area">
            <helix-icon name="polygon"></helix-icon>
          </helix-icon-button>
          <helix-icon-button label="Draw a route">
            <helix-icon name="path"></helix-icon>
          </helix-icon-button>
        </helix-toolbar>
      </helix-stage-panel>

      <helix-stage-panel
        label="Layers"
        slot="start"
      >
        <helix-flex
          direction="column"
          gap="sm"
        >
          <helix-text
            as="h2"
            scale="label"
          >
            Layers
          </helix-text>
          <helix-checkbox
            default-checked
            label="Roads"
          ></helix-checkbox>
          <helix-checkbox
            default-checked
            label="Rivers"
          ></helix-checkbox>
          <helix-checkbox label="Buildings"></helix-checkbox>
        </helix-flex>
      </helix-stage-panel>

      <helix-stage-panel
        label="Status"
        slot="bottom-start"
      >
        <helix-text scale="caption">Updated at 9:41</helix-text>
      </helix-stage-panel>

      <helix-stage-panel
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
      </helix-stage-panel>
    </helix-stage>
  )
}
