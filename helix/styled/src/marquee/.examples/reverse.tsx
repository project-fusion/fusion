export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="md"
    >
      <helix-marquee>
        <helix-tag>Accessible</helix-tag>
        <helix-tag>Themeable</helix-tag>
        <helix-tag>Server rendered</helix-tag>
        <helix-tag>Framework free</helix-tag>
        <helix-tag>Right to left</helix-tag>
      </helix-marquee>
      <helix-marquee
        reverse
        speed={24}
      >
        <helix-tag tone="primary">Lists</helix-tag>
        <helix-tag tone="primary">Tables</helix-tag>
        <helix-tag tone="primary">Charts</helix-tag>
        <helix-tag tone="primary">Maps</helix-tag>
        <helix-tag tone="primary">Editors</helix-tag>
      </helix-marquee>
    </helix-flex>
  )
}
