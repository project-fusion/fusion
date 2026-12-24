const accents = [
  { color: '#3366ff', name: 'Blue' },
  { color: '#22a35a', name: 'Green' },
  { color: '#f97316', name: 'Orange' },
  { color: '#8b5cf6', name: 'Purple' },
]

export function Example() {
  return (
    <helix-radio-group
      default-value="blue"
      label="Accent"
      orientation="horizontal"
    >
      {accents.map(({ color, name }) => (
        <helix-radio
          chip
          key={name}
          value={name.toLowerCase()}
        >
          <i
            className="swatch"
            slot="icon"
            style={{ background: color }}
          />
          {name}
        </helix-radio>
      ))}
    </helix-radio-group>
  )
}
