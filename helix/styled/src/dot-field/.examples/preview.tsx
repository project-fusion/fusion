export function Example() {
  return (
    <helix-dot-field style={{ blockSize: '24rem', borderRadius: 'var(--helix-radii-md)' }}>
      <helix-empty heading="Ask the Assistant">
        <helix-icon
          name="chat-teardrop-text"
          slot="icon"
        />
        Change a page, write a post, or ask what the site says.
      </helix-empty>
    </helix-dot-field>
  )
}
