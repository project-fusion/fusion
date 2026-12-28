export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="md"
    >
      <table
        data-hidden-visually
        id="page-times"
      >
        <caption>Pages by weight and load time</caption>
        <thead>
          <tr>
            <th scope="col">Page</th>
            <th scope="col">Weight</th>
            <th scope="col">Load</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Home</th>
            <td data-value="420">420</td>
            <td data-value="1.1">1.1</td>
          </tr>
          <tr>
            <th scope="row">Pricing</th>
            <td data-value="610">610</td>
            <td data-value="1.6">1.6</td>
          </tr>
          <tr>
            <th scope="row">Docs</th>
            <td data-value="380">380</td>
            <td data-value="0.9">0.9</td>
          </tr>
          <tr>
            <th scope="row">Blog</th>
            <td data-value="980">980</td>
            <td data-value="2.4">2.4</td>
          </tr>
          <tr>
            <th scope="row">Gallery</th>
            <td data-value="1450">1,450</td>
            <td data-value="3.2">3.2</td>
          </tr>
          <tr>
            <th scope="row">Contact</th>
            <td data-value="300">300</td>
            <td data-value="0.7">0.7</td>
          </tr>
        </tbody>
      </table>

      <helix-scatter-chart
        for="page-times"
        reference-lines="2.5 Slow"
        x-title="Weight in kilobytes"
        y-title="Load in seconds"
      ></helix-scatter-chart>
    </helix-flex>
  )
}
