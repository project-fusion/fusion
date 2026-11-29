export function Example() {
  return (
    <helix-combobox
      label="Language"
      name="language"
      placeholder="Search languages"
      presentation="sheet"
    >
      <helix-option value="go">Go</helix-option>
      <helix-option value="kotlin">Kotlin</helix-option>
      <helix-option value="python">Python</helix-option>
      <helix-option value="ruby">Ruby</helix-option>
      <helix-option value="rust">Rust</helix-option>
      <helix-option value="swift">Swift</helix-option>
      <helix-option value="typescript">TypeScript</helix-option>
    </helix-combobox>
  )
}
