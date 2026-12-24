import './your-own-motion.css'

export function Example() {
  return (
    <helix-flex
      align-items="center"
      gap="md"
    >
      <helix-motion-toggle></helix-motion-toggle>
      <span className="live"></span>
      <helix-text>Recording</helix-text>
    </helix-flex>
  )
}
