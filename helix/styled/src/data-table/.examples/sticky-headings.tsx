const PLANTS = Array.from({ length: 40 }, (_, index) => ({
  bed: `Bed ${(index % 6) + 1}`,
  id: String(index + 1),
  plant: ['Lavender', 'Sage', 'Yarrow', 'Aster', 'Fern'][index % 5],
  planted: `2026-${String((index % 9) + 1).padStart(2, '0')}-14`,
  water: 2 + (index % 4),
}))

export function Example() {
  return (
    <helix-data-table
      label="Plants"
      row-key="id"
      rows={PLANTS}
      sticky-headings
    >
      <helix-table-column
        field="plant"
        sortable
      >
        Plant
      </helix-table-column>
      <helix-table-column
        field="bed"
        sortable
      >
        Bed
      </helix-table-column>
      <helix-table-column
        field="planted"
        sortable
      >
        Planted
      </helix-table-column>
      <helix-table-column
        field="water"
        sortable
        text-align="end"
      >
        Liters
      </helix-table-column>
    </helix-data-table>
  )
}
