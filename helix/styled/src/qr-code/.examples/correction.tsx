export function Example() {
  return (
    <helix-flex
      align-items="center"
      gap="lg"
      wrap
    >
      <helix-qr-code
        correction="L"
        value="https://fusion.dev/design"
      ></helix-qr-code>
      <helix-qr-code
        correction="H"
        value="https://fusion.dev/design"
      ></helix-qr-code>
    </helix-flex>
  )
}
