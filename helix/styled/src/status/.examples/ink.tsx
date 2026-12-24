export function Example() {
  return (
    <helix-flex
      align-items="center"
      gap="lg"
      wrap
    >
      <helix-status
        ink="tone"
        tone="success"
      >
        Ready
      </helix-status>
      <helix-status
        ink="tone"
        tone="danger"
      >
        Suspended
      </helix-status>
    </helix-flex>
  )
}
