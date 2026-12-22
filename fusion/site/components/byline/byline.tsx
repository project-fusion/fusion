/** Who wrote a piece, at its foot: their face and their name. */
export function Byline({ author }: { author: string }) {
  return (
    <helix-flex align-items="center" gap="sm">
      <helix-avatar name={author}></helix-avatar>
      <helix-text scale="caption">{author}</helix-text>
    </helix-flex>
  )
}
