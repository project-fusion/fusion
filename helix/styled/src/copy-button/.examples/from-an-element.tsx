export function Example() {
  return (
    <helix-flex
      align-items="center"
      gap="xs"
    >
      <helix-code id="install">bun add @fusion.dev/helix</helix-code>
      <helix-copy-button
        from="install"
        label="Copy command"
      ></helix-copy-button>
    </helix-flex>
  )
}
