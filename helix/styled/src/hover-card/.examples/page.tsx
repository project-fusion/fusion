export function Example() {
  return (
    <helix-text as="p">
      The photos are from{' '}
      <a
        data-link
        href="#sea"
        id="sea"
      >
        Light Under the Sea
      </a>
      <helix-hover-card for="sea">
        <helix-flex
          direction="column"
          gap="sm"
        >
          <helix-image
            alt="Sunlight through the surface of the sea, seen from below"
            shape="rounded"
            src="/media/scale/seawater-400.jpg"
          ></helix-image>
          <helix-text scale="body-strong">Light Under the Sea</helix-text>
          <helix-text emphasis="muted">Twelve photos taken just below the surface.</helix-text>
        </helix-flex>
      </helix-hover-card>{' '}
      in the travel journal.
    </helix-text>
  )
}
