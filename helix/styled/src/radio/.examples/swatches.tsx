const accents = ['Blue', 'Green', 'Orange', 'Purple']

export function Example() {
  return (
    <helix-radio-group
      default-value="blue"
      label="Accent"
      orientation="horizontal"
    >
      {accents.map((name) => (
        <helix-radio
          chip
          key={name}
          value={name.toLowerCase()}
        >
          <i
            className={`swatch ${name.toLowerCase()}`}
            slot="icon"
          />
          {name}
        </helix-radio>
      ))}
    </helix-radio-group>
  )
}
