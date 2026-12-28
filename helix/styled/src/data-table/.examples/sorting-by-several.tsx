const WORK = [
  { due: '2027-01-12', status: 'Open', task: 'Order the chairs' },
  { due: '2027-01-08', status: 'Done', task: 'Book the hall' },
  { due: '2027-01-20', status: 'Open', task: 'Print the programs' },
  { due: '2027-01-15', status: 'Done', task: 'Write the invitations' },
  { due: '2027-01-05', status: 'Open', task: 'Call the florist' },
]

export function Example() {
  return (
    <helix-data-table
      default-sort="status:asc,due:desc"
      label="Work"
      multiple-sort
      row-key="task"
      rows={WORK}
    >
      <helix-table-column
        field="task"
        menu
        sortable
      >
        Task
      </helix-table-column>
      <helix-table-column
        field="status"
        menu
        sortable
      >
        Status
      </helix-table-column>
      <helix-table-column
        field="due"
        menu
        sortable
      >
        Due
      </helix-table-column>
    </helix-data-table>
  )
}
