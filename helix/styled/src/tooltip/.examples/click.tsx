import './click.css'

export function Example() {
  return (
    <div className="row">
      <helix-text>Usage this month</helix-text>
      <helix-icon-button
        aria-describedby="usage-tip"
        emphasis="ghost"
        id="usage"
        label="About usage"
      >
        <helix-icon name="info"></helix-icon>
      </helix-icon-button>
      <helix-tooltip
        content="Counts every request since the 1st, updated each hour."
        for="usage"
        id="usage-tip"
        show-on="click"
      ></helix-tooltip>
    </div>
  )
}
