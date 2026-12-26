import { useState } from 'react'

const REASONS: Record<string, string> = { size: 'is over 2 MB', type: 'is not an image' }

export function Example() {
  const [message, setMessage] = useState('')

  // Sent after `change`, so the message about this pick stays.
  const refused = (event: CustomEvent<{ files: { file: File; reason: string }[] }>) => {
    setMessage(
      event.detail.files.map(({ file, reason }) => `${file.name} ${REASONS[reason]}.`).join(' '),
    )
  }

  return (
    <helix-flex
      direction="column"
      gap="xs"
    >
      <helix-file-input
        accept="image/*"
        hint="Images up to 2 MB each"
        label="Photos"
        max-file-size={2_097_152}
        multiple
        name="photos"
        onChange={() => setMessage('')}
        onhelix-reject={refused}
      >
        <span slot="trigger">Choose files, or drop them here</span>
      </helix-file-input>
      <helix-text>{message}</helix-text>
    </helix-flex>
  )
}
