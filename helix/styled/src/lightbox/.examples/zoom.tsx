export function Example() {
  return (
    <>
      <helix-button
        command="--show"
        commandfor="photo"
      >
        Open photo
      </helix-button>

      {/* The lightbox starts open, so the preview shows it. */}
      <helix-lightbox
        controls
        id="photo"
        label="Sea photo"
        max-zoom={3}
        open
      >
        <helix-lightbox-item
          label="Sunlight under the sea"
          value="seawater"
        >
          <helix-image
            alt="Sunlight through the surface of the sea, seen from below"
            src="/media/scale/seawater.jpg"
          ></helix-image>
        </helix-lightbox-item>
      </helix-lightbox>
    </>
  )
}
