import './format-bar.css'

export function Example() {
  return (
    <div className="studio">
      <h2 id="heading">A place of recreation</h2>
      <p id="body">
        New activities and familiar traditions, with time away from{' '}
        <mark id="picked">
          <em>everyday stress</em>
        </mark>{' '}
        and room to try something for the first time.
      </p>

      <helix-edit-overlay>
        <helix-edit-overlay-outline
          for="heading"
          kind="field"
          name="Title"
        ></helix-edit-overlay-outline>
        <helix-edit-overlay-outline
          for="body"
          kind="field"
          name="Body"
          status="chosen"
        ></helix-edit-overlay-outline>
        <helix-edit-overlay-format-bar
          for="picked"
          marks="bold italic link bullet-list"
          value="italic"
        ></helix-edit-overlay-format-bar>
      </helix-edit-overlay>
    </div>
  )
}
