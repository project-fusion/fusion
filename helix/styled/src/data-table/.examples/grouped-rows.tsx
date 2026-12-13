const GROUPS = [
  { key: 'doing', label: 'In progress' },
  { key: 'todo', label: 'To do' },
  { key: 'done', label: 'Done' },
]

const TASKS = [
  { id: 'T-14', owner: 'Ada', points: 3, status: 'todo', title: 'Write the release notes' },
  { id: 'T-12', owner: 'Grace', points: 5, status: 'doing', title: 'Move search to the server' },
  { id: 'T-9', owner: 'Linus', points: 2, status: 'done', title: 'Fix the date filter' },
  { id: 'T-15', owner: 'Grace', points: 1, status: 'todo', title: 'Rename the export button' },
  { id: 'T-11', owner: 'Ada', points: 8, status: 'doing', title: 'Add grouped rows' },
  { id: 'T-8', owner: 'Linus', points: 3, status: 'done', title: 'Cache the column widths' },
  { id: 'T-16', owner: 'Ada', points: 2, status: 'todo', title: 'Review the empty state' },
]

export function Example() {
  return (
    <helix-data-table
      group-by="status"
      groups={GROUPS}
      label="Tasks"
      row-key="id"
      rows={TASKS}
    >
      <helix-table-column
        field="title"
        sortable
        width="minmax(8rem, 1fr)"
      >
        Task
      </helix-table-column>
      <helix-table-column
        field="owner"
        sortable
      >
        Owner
      </helix-table-column>
      <helix-table-column
        field="points"
        sortable
        text-align="end"
      >
        Points
      </helix-table-column>
    </helix-data-table>
  )
}
