export function Example() {
  return (
    <helix-grid style={{ '--grid-columns': 'minmax(0, 24rem)' }}>
      <helix-image
        alt="Sunlight through the surface of the sea, seen from below"
        shape="rounded"
        src="/media/scale/seawater-800.jpg"
        style={{ '--image-aspect': '16 / 9' }}
      ></helix-image>
    </helix-grid>
  )
}
