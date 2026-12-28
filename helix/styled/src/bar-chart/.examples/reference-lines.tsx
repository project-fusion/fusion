export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="md"
    >
      <table
        data-hidden-visually
        id="goal-orders"
      >
        <caption>Orders a month</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Orders</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Jan</th>
            <td data-value="320">320</td>
          </tr>
          <tr>
            <th scope="row">Feb</th>
            <td data-value="410">410</td>
          </tr>
          <tr>
            <th scope="row">Mar</th>
            <td data-value="380">380</td>
          </tr>
          <tr>
            <th scope="row">Apr</th>
            <td data-value="520">520</td>
          </tr>
          <tr>
            <th scope="row">May</th>
            <td data-value="610">610</td>
          </tr>
          <tr>
            <th scope="row">Jun</th>
            <td data-value="470">470</td>
          </tr>
        </tbody>
      </table>

      <helix-bar-chart
        for="goal-orders"
        reference-lines="500 Target"
        x-title="Month"
        y-title="Orders"
      ></helix-bar-chart>

      <helix-bar-chart
        for="goal-orders"
        orientation="horizontal"
        reference-lines="500 Target"
        x-title="Orders"
        y-title="Month"
      ></helix-bar-chart>
    </helix-flex>
  )
}
