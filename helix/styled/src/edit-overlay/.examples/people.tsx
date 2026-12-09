import './people.css'

export function Example() {
  return (
    <div className="studio">
      <section id="sessions">
        <h2>Summer 2027 sessions</h2>
      </section>
      <section id="dates">
        <div className="dates">
          <div>
            <strong>June 12</strong>
            <span>Session A begins</span>
          </div>
          <div>
            <strong>June 26</strong>
            <span>Session B begins</span>
          </div>
          <div>
            <strong>July 10</strong>
            <span>Session C begins</span>
          </div>
        </div>
      </section>
      <section id="quote">
        <blockquote>
          “The best summers of my life, from the first canoe to the last campfire.”
        </blockquote>
      </section>

      <helix-edit-overlay>
        <helix-edit-overlay-outline
          for="sessions"
          name="Heading"
          value="sessions"
        ></helix-edit-overlay-outline>
        <helix-edit-overlay-outline
          for="dates"
          name="Facts"
          status="proposed"
          value="dates"
        ></helix-edit-overlay-outline>
        <helix-edit-overlay-outline
          color="#c2410c"
          for="quote"
          name="Quote"
          person="Ana Reyes"
          status="presence"
          value="quote"
        ></helix-edit-overlay-outline>
      </helix-edit-overlay>
    </div>
  )
}
