export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="md"
    >
      <table
        data-hidden-visually
        id="goal-sessions"
      >
        <caption>Sessions a month</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Sessions</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Jan</th>
            <td data-value="1180">1,180</td>
          </tr>
          <tr>
            <th scope="row">Feb</th>
            <td data-value="1240">1,240</td>
          </tr>
          <tr>
            <th scope="row">Mar</th>
            <td data-value="1190">1,190</td>
          </tr>
          <tr>
            <th scope="row">Apr</th>
            <td data-value="1320">1,320</td>
          </tr>
          <tr>
            <th scope="row">May</th>
            <td data-value="1410">1,410</td>
          </tr>
          <tr>
            <th scope="row">Jun</th>
            <td data-value="1380">1,380</td>
          </tr>
        </tbody>
      </table>

      <helix-line-chart
        for="goal-sessions"
        reference-lines="1500 Target; 1210 Last year"
        x-title="Month"
        y-title="Sessions"
      ></helix-line-chart>
    </helix-flex>
  )
}
