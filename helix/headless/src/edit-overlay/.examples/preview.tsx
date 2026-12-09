import './preview.css'

export function Example() {
  return (
    <div className="studio">
      <section id="hero">
        <h1>Where summer starts on the water</h1>
        <p>Two weeks of lake days, cabin nights, and friends who stay.</p>
      </section>
      <section id="facts">
        <p>Since 1971, with 34 activities, a 6-acre lake, and 50 counselors.</p>
      </section>

      <helix-headless-edit-overlay>
        <helix-headless-edit-overlay-outline
          for="hero"
          movable
          name="Hero"
          status="chosen"
          value="hero"
        >
          <helix-headless-edit-overlay-tools slot="toolbar"></helix-headless-edit-overlay-tools>
        </helix-headless-edit-overlay-outline>
        <helix-headless-edit-overlay-outline
          addable
          for="facts"
          name="Facts"
          status="hover"
          value="facts"
        ></helix-headless-edit-overlay-outline>
      </helix-headless-edit-overlay>
    </div>
  )
}
