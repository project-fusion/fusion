/**
 * The map's tile source could not be reached: the request for its TileJSON or
 * its tiles got no answer, whether the source is down, its address is wrong,
 * the network is gone or something in the browser canceled it. Sent from the
 * frame, which then matches `:state(failed)` and says so in a line over the
 * map.
 *
 * **What a page handles to say more or to draw its own fallback**, since the
 * frame can only say that the tiles did not load, not why. The state ends
 * when the map is drawn whole.
 */
export class HelixMapErrorEvent extends Event {
  static readonly eventName = 'helix-map-error'

  constructor() {
    super(HelixMapErrorEvent.eventName, { bubbles: true, cancelable: false, composed: true })
  }
}
