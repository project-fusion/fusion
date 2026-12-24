export function Example() {
  return (
    <helix-flex
      align-items="center"
      gap="lg"
      wrap
    >
      <helix-status
        emphasis="outlined"
        tone="info"
      >
        Scheduled
      </helix-status>
      <helix-status tone="info">In review</helix-status>
    </helix-flex>
  )
}
