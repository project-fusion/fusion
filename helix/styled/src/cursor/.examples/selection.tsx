import './selection.css'

export function Example() {
  return (
    <div className="page">
      <helix-text as="p">
        The new ledger opens on Monday, and{' '}
        <mark className="selection">every invoice moves with it</mark>.
      </helix-text>
      <helix-cursor
        name="Grace"
        series={4}
        x={150}
        y={76}
      ></helix-cursor>
    </div>
  )
}
