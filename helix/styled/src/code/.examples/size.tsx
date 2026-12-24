export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="sm"
    >
      <helix-text
        as="h2"
        scale="heading"
      >
        Set <helix-code>data-density</helix-code>
      </helix-text>
      <helix-text
        as="p"
        scale="body"
      >
        Put <helix-code>data-density</helix-code> on a container, and every control inside it takes
        that spacing.
      </helix-text>
      <helix-text
        as="p"
        emphasis="muted"
        scale="caption"
      >
        The default is <helix-code>md</helix-code>.
      </helix-text>
    </helix-flex>
  )
}
