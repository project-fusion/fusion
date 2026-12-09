import './headings.css'

export function Example() {
  return (
    <div className="studio">
      <div className="centered">
        <h1 id="welcome">Where summer starts on the water</h1>
      </div>
      <div className="left">
        <p id="eyebrow">Living and learning outdoors</p>
        <h2 id="section-title">Grow in friendship, courage, and confidence</h2>
      </div>

      <helix-edit-overlay>
        <helix-edit-overlay-outline
          for="welcome"
          kind="field"
          name="Title"
          status="chosen"
        ></helix-edit-overlay-outline>
        <helix-edit-overlay-outline
          for="eyebrow"
          kind="field"
          name="Eyebrow"
          status="hover"
        ></helix-edit-overlay-outline>
        <helix-edit-overlay-outline
          for="section-title"
          kind="field"
          name="Title"
          status="chosen"
        ></helix-edit-overlay-outline>
      </helix-edit-overlay>
    </div>
  )
}
