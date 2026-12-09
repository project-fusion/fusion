export function Example() {
  return (
    <helix-flex
      align-items="center"
      gap="lg"
      wrap
    >
      <helix-qr-code
        shape="square"
        value="https://fusion.dev"
      ></helix-qr-code>
      <helix-qr-code
        shape="rounded"
        value="https://fusion.dev"
      ></helix-qr-code>
      <helix-qr-code
        shape="dots"
        value="https://fusion.dev"
      ></helix-qr-code>
    </helix-flex>
  )
}
