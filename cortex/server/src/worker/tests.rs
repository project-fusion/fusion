use super::*;

#[test]
fn the_wait_grows_once_it_has_passed_and_not_with_each_item() {
    let start = Instant::now();
    let first = longer(None, start);
    assert_eq!(first, (AWAY_WAIT, start + AWAY_WAIT));
    let soon = start + Duration::from_secs(5);
    assert_eq!(longer(Some(first), soon), first, "another item, meanwhile");
    let mut kept = first;
    for seconds in [120, 240, 480, 600, 600] {
        kept = longer(Some(kept), kept.1);
        assert_eq!(kept.0, Duration::from_secs(seconds));
    }
    let later = kept.1 + FAILED_WAIT;
    assert_eq!(longer(Some(kept), later).0, AWAY_WAIT, "a later outage");
}
