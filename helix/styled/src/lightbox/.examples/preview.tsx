import './preview.css'

export function Example() {
  return (
    <>
      <helix-button
        command="--show"
        commandfor="gallery"
      >
        Open gallery
      </helix-button>

      {/* The lightbox starts open, so the preview shows it. */}
      <helix-lightbox
        id="gallery"
        label="Beach photos"
        loop
        open
      >
        <helix-button-group
          label="Lightbox actions"
          layout="spaced"
          slot="header"
        >
          <helix-icon-button
            command="--previous"
            commandfor="gallery"
            label="Previous picture"
          >
            <helix-icon name="caret-left"></helix-icon>
          </helix-icon-button>
          <helix-icon-button
            command="--next"
            commandfor="gallery"
            label="Next picture"
          >
            <helix-icon name="caret-right"></helix-icon>
          </helix-icon-button>
          <helix-icon-button
            command="--close"
            commandfor="gallery"
            label="Close"
          >
            <helix-icon name="x"></helix-icon>
          </helix-icon-button>
        </helix-button-group>

        <helix-lightbox-item
          label="Sunlight through the surface of the sea, seen from below"
          value="seawater"
        >
          <helix-image
            alt="Sunlight through the surface of the sea, seen from below"
            src="/media/scale/seawater-800.jpg"
          ></helix-image>
          <helix-text slot="description">Shallow water at the beach in the morning.</helix-text>
        </helix-lightbox-item>

        <helix-lightbox-item
          label="The sun low over open water"
          value="ocean-sun"
        >
          <helix-image
            alt="The sun low over open water"
            src="/media/scale/ocean-sun.jpg"
          ></helix-image>
          <helix-text slot="description">Sunset over the ocean the same day.</helix-text>
        </helix-lightbox-item>
      </helix-lightbox>
    </>
  )
}
