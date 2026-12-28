export function Example() {
  return (
    <helix-flex
      direction="column"
      gap="md"
    >
      <table
        data-hidden-visually
        id="uneven-load"
      >
        <caption>Load at each check, in percent</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Load</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">
              <time dateTime="2026-03-02">Mar 2</time>
            </th>
            <td data-value="42">42</td>
          </tr>
          <tr>
            <th scope="row">
              <time dateTime="2026-03-04">Mar 4</time>
            </th>
            <td data-value="47">47</td>
          </tr>
          <tr>
            <th scope="row">
              <time dateTime="2026-03-05">Mar 5</time>
            </th>
            <td data-value="45">45</td>
          </tr>
          <tr>
            <th scope="row">
              <time dateTime="2026-03-20">Mar 20</time>
            </th>
            <td data-value="61">61</td>
          </tr>
          <tr>
            <th scope="row">
              <time dateTime="2026-03-23">Mar 23</time>
            </th>
            <td data-value="58">58</td>
          </tr>
          <tr>
            <th scope="row">
              <time dateTime="2026-04-14">Apr 14</time>
            </th>
            <td data-value="72">72</td>
          </tr>
        </tbody>
      </table>

      <helix-line-chart
        category-scale="time"
        for="uneven-load"
        markers
      ></helix-line-chart>
    </helix-flex>
  )
}
