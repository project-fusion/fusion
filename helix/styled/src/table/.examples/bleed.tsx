import './bleed.css'

export function Example() {
  return (
    <>
      <div className="panel">
        <p className="heading">Ending at the words</p>
        <helix-divider></helix-divider>
        <helix-table
          bleed="none"
          className="plans"
          label="Plans"
        >
          <helix-table-column>Plan</helix-table-column>
          <helix-table-column>Seats</helix-table-column>
          <helix-table-column>Storage</helix-table-column>
          <helix-table-column text-align="end">Price a month</helix-table-column>
          <helix-table-row>
            <helix-table-cell header>Starter</helix-table-cell>
            <helix-table-cell>3</helix-table-cell>
            <helix-table-cell>10 GB</helix-table-cell>
            <helix-table-cell>$0</helix-table-cell>
          </helix-table-row>
          <helix-table-row current="true">
            <helix-table-cell header>Team</helix-table-cell>
            <helix-table-cell>20</helix-table-cell>
            <helix-table-cell>1 TB</helix-table-cell>
            <helix-table-cell>$48</helix-table-cell>
          </helix-table-row>
          <helix-table-row>
            <helix-table-cell header>Business</helix-table-cell>
            <helix-table-cell>Unlimited</helix-table-cell>
            <helix-table-cell>5 TB</helix-table-cell>
            <helix-table-cell>$120</helix-table-cell>
          </helix-table-row>
        </helix-table>
      </div>

      <div className="panel">
        <p className="heading">Reaching past the words</p>
        <helix-divider></helix-divider>
        <helix-table
          className="plans"
          label="Plans"
        >
          <helix-table-column>Plan</helix-table-column>
          <helix-table-column>Seats</helix-table-column>
          <helix-table-column>Storage</helix-table-column>
          <helix-table-column text-align="end">Price a month</helix-table-column>
          <helix-table-row>
            <helix-table-cell header>Starter</helix-table-cell>
            <helix-table-cell>3</helix-table-cell>
            <helix-table-cell>10 GB</helix-table-cell>
            <helix-table-cell>$0</helix-table-cell>
          </helix-table-row>
          <helix-table-row current="true">
            <helix-table-cell header>Team</helix-table-cell>
            <helix-table-cell>20</helix-table-cell>
            <helix-table-cell>1 TB</helix-table-cell>
            <helix-table-cell>$48</helix-table-cell>
          </helix-table-row>
          <helix-table-row>
            <helix-table-cell header>Business</helix-table-cell>
            <helix-table-cell>Unlimited</helix-table-cell>
            <helix-table-cell>5 TB</helix-table-cell>
            <helix-table-cell>$120</helix-table-cell>
          </helix-table-row>
        </helix-table>
      </div>
    </>
  )
}
