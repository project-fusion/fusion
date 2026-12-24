import './zoom.css'

export function Example() {
  return (
    <>
      <helix-headless-button
        command="--show"
        commandfor="photo"
      >
        Open photo
      </helix-headless-button>

      {/* The lightbox starts open, so the preview shows it. */}
      <helix-headless-lightbox
        id="photo"
        label="Sea photo"
        max-zoom={3}
        open
      >
        <div slot="header">
          <helix-headless-icon-button
            command="--close"
            commandfor="photo"
            label="Close"
          >
            <helix-headless-icon name="x"></helix-headless-icon>
          </helix-headless-icon-button>
        </div>

        <helix-headless-lightbox-item
          label="Sunlight under the sea"
          value="seawater"
        >
          <img
            alt="Sunlight through the surface of the sea, seen from below"
            src="/media/scale/seawater.jpg"
          />
        </helix-headless-lightbox-item>
      </helix-headless-lightbox>
    </>
  )
}
