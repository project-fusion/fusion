import './in-a-card.css'

export function Example() {
  return (
    <helix-card
      aria-labelledby="session-title"
      className="session"
    >
      <helix-text
        as="h3"
        id="session-title"
        scale="title"
      >
        Session two
      </helix-text>
      <helix-description-list
        direction="row"
        stack="never"
      >
        <helix-description-list-item label="Dates">June 13 to June 25</helix-description-list-item>
        <helix-description-list-item label="Ages">8 to 12</helix-description-list-item>
        <helix-description-list-item label="Cost">$2,450</helix-description-list-item>
      </helix-description-list>
    </helix-card>
  )
}
