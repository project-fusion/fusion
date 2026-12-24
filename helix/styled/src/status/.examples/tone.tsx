export function Example() {
  return (
    <helix-flex
      align-items="center"
      gap="lg"
      wrap
    >
      <helix-status>Draft</helix-status>
      <helix-status tone="primary">Selected</helix-status>
      <helix-status tone="accent">Featured</helix-status>
      <helix-status tone="info">In review</helix-status>
      <helix-status tone="success">Published</helix-status>
      <helix-status tone="warning">Needs a record</helix-status>
      <helix-status tone="danger">Not answering</helix-status>
    </helix-flex>
  )
}
