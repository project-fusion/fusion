export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="md"
    >
      <table
        data-hidden-visually
        id="storage-use"
      >
        <caption>Storage by month, in gigabytes</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Photos</th>
            <th scope="col">Video</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Jan</th>
            <td data-value="120">120</td>
            <td data-value="80">80</td>
          </tr>
          <tr>
            <th scope="row">Feb</th>
            <td data-value="140">140</td>
            <td data-value="95">95</td>
          </tr>
          <tr>
            <th scope="row">Mar</th>
            <td data-value="155">155</td>
            <td data-value="130">130</td>
          </tr>
          <tr>
            <th scope="row">Apr</th>
            <td data-value="170">170</td>
            <td data-value="150">150</td>
          </tr>
          <tr>
            <th scope="row">May</th>
            <td data-value="190">190</td>
            <td data-value="185">185</td>
          </tr>
          <tr>
            <th scope="row">Jun</th>
            <td data-value="210">210</td>
            <td data-value="230">230</td>
          </tr>
        </tbody>
      </table>

      <helix-area-chart
        for="storage-use"
        reference-lines="500 Plan"
        x-title="Month"
        y-title="Gigabytes"
      ></helix-area-chart>
    </helix-flex>
  )
}
