import './preview.css'

export function Example() {
  return (
    <div className="studio">
      <div className="site">
        <section
          className="hero"
          id="hero"
        >
          <h1 id="hero-title">Where summer starts on the water</h1>
          <p id="hero-text">Two weeks of lake days, cabin nights, and friends who stay.</p>
        </section>
        <section
          className="facts"
          id="facts"
        >
          <div>
            <strong>Since 1971</strong>
            <span>Run by former campers</span>
          </div>
          <div>
            <strong>34 activities</strong>
            <span>Chosen each morning</span>
          </div>
          <div>
            <strong>6-acre lake</strong>
            <span>Canoes and paddleboards</span>
          </div>
          <div>
            <strong>50 counselors</strong>
            <span>From across the country</span>
          </div>
        </section>
        <section
          className="story"
          id="story"
        >
          <h2>What a day at camp holds</h2>
          <p>
            Mornings on the water, afternoons in the woodshop, and a campfire to end every night.
          </p>
        </section>
      </div>

      <helix-edit-overlay>
        <helix-edit-overlay-outline
          for="hero"
          movable
          name="Hero"
          status="chosen"
          value="hero"
        >
          <helix-edit-overlay-tools slot="toolbar"></helix-edit-overlay-tools>
        </helix-edit-overlay-outline>
        <helix-edit-overlay-outline
          for="hero-title"
          kind="field"
          name="Title"
          status="chosen"
        ></helix-edit-overlay-outline>
        <helix-edit-overlay-outline
          for="hero-text"
          kind="field"
          name="Lede"
        ></helix-edit-overlay-outline>
        <helix-edit-overlay-outline
          addable
          for="facts"
          name="Facts"
          status="hover"
          value="facts"
        ></helix-edit-overlay-outline>
        <helix-edit-overlay-outline
          for="story"
          name="Section"
          value="story"
        ></helix-edit-overlay-outline>
      </helix-edit-overlay>
    </div>
  )
}
