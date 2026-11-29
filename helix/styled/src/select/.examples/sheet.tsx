export function Example() {
  return (
    <helix-select
      default-value="two"
      label="Language"
      name="language"
      presentation="sheet"
    >
      <helix-option value="one">English</helix-option>
      <helix-option value="two">Spanish</helix-option>
      <helix-option value="three">French</helix-option>
      <helix-option value="four">German</helix-option>
      <helix-option value="five">Portuguese</helix-option>
    </helix-select>
  )
}
