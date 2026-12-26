import { useState } from 'react'

const TAGS = [
  { label: 'Bug', value: 'bug' },
  { label: 'Chore', value: 'chore' },
  { label: 'Documentation', value: 'docs' },
  { label: 'Feature', value: 'feature' },
  { label: 'Regression', value: 'regression' },
]

export function Example() {
  const [tags, setTags] = useState(TAGS)

  const created = (event: CustomEvent<{ value: string }>) => {
    const { value } = event.detail
    setTags((held) => [...held, { label: value, value }])
  }

  return (
    <helix-combobox
      creatable
      hint="Choose a tag or type a new one"
      label="Tags"
      multiple
      name="tags"
      onhelix-create={created}
      placeholder="Search or add"
    >
      {tags.map((tag) => (
        <helix-option
          key={tag.value}
          value={tag.value}
        >
          {tag.label}
        </helix-option>
      ))}
    </helix-combobox>
  )
}
