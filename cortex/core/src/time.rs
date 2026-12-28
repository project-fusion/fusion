//! The one type for a time in Cortex, and every form it is written in.
//!
//! **A stored time is compared as text**, by the `SQLite` stores and by the
//! pages that sort what they are sent, so its form may never change by a
//! character. Each form is written here and pinned by the tests below, and
//! the library that keeps the calendar can change behind them.

use std::{
    fmt,
    ops::{Add, AddAssign, Sub},
    str::FromStr,
    time::Duration,
};

use chrono::{DateTime, Local, SecondsFormat, Utc};
use serde::{de::Error as _, Deserialize, Deserializer, Serialize, Serializer};

/// A moment, in UTC.
///
/// ```
/// use fusion_cortex_core::Time;
///
/// let time: Time = "2026-12-28T09:30:00-06:00".parse().unwrap();
/// assert_eq!(time.to_string(), "2026-12-28T15:30:00Z");
/// ```
#[derive(Clone, Copy, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
pub struct Time(DateTime<Utc>);

/// Text that is not a time as RFC 3339 writes one.
#[derive(Clone, Copy, Debug, Eq, PartialEq, thiserror::Error)]
#[error("not a time, which is written as 2026-10-19T09:30:00Z")]
pub struct NotATime;

impl Time {
    /// The time now, to the microsecond, which is what Postgres keeps.
    /// Linux's clock reads finer, and a time taken in full would read back
    /// from a table as another one.
    #[must_use]
    pub fn now() -> Self {
        Self(Utc::now()).to_micros()
    }

    /// This time with nothing finer than a microsecond.
    #[must_use]
    pub fn to_micros(self) -> Self {
        // Down, before 1970 as after it.
        Self(DateTime::from_timestamp_micros(self.as_micros()).unwrap_or(self.0))
    }

    /// The time `seconds` after 1970 began, where there is one.
    #[must_use]
    pub fn from_seconds(seconds: i64) -> Option<Self> {
        DateTime::from_timestamp(seconds, 0).map(Self)
    }

    /// The time `millis` milliseconds after 1970 began, where there is one.
    #[must_use]
    pub fn from_millis(millis: i64) -> Option<Self> {
        DateTime::from_timestamp_millis(millis).map(Self)
    }

    /// Whole microseconds since 1970 began, rounded down.
    #[must_use]
    pub fn as_micros(self) -> i64 {
        self.0.timestamp_micros()
    }

    /// Whole seconds from `earlier` to this time, below 0 where it is later,
    /// with a part of a second dropped.
    #[must_use]
    pub fn seconds_since(self, earlier: Self) -> i64 {
        (self.0 - earlier.0).num_seconds()
    }

    /// As Trace's `SQLite` tables hold it: `+00:00` at the end, and no digits
    /// past the second, or 3, 6, or 9 of them.
    #[must_use]
    pub fn with_offset(self) -> String {
        self.0.to_rfc3339()
    }

    /// As Engram's `SQLite` tables hold it: 9 digits past the second, and `Z`.
    #[must_use]
    pub fn to_nanos_text(self) -> String {
        self.0.to_rfc3339_opts(SecondsFormat::Nanos, true)
    }

    /// With 6 digits past the second, and `Z`.
    #[must_use]
    pub fn to_micros_text(self) -> String {
        self.0.to_rfc3339_opts(SecondsFormat::Micros, true)
    }

    /// To the second, and `Z`, with the rest dropped.
    #[must_use]
    pub fn to_seconds_text(self) -> String {
        self.0.to_rfc3339_opts(SecondsFormat::Secs, true)
    }

    /// The date in UTC, such as `December 28, 2026`.
    #[must_use]
    pub fn date(self) -> String {
        self.0.format("%B %-d, %Y").to_string()
    }

    /// The date where the reader is, such as `December 28, 2026`.
    #[must_use]
    pub fn local_date(self) -> String {
        self.0
            .with_timezone(&Local)
            .format("%B %-d, %Y")
            .to_string()
    }

    /// The date and time where the reader is, such as
    /// `December 28, 2026 09:30`.
    #[must_use]
    pub fn local_date_and_time(self) -> String {
        self.0
            .with_timezone(&Local)
            .format("%B %-d, %Y %H:%M")
            .to_string()
    }
}

/// As JSON holds it: `Z` at the end, and no digits past the second, or 3, 6,
/// or 9 of them.
impl fmt::Display for Time {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0.to_rfc3339_opts(SecondsFormat::AutoSi, true))
    }
}

/// Reads RFC 3339 and nothing looser. A space or a small `t` may stand where
/// the `T` does.
impl FromStr for Time {
    type Err = NotATime;

    fn from_str(text: &str) -> Result<Self, NotATime> {
        DateTime::parse_from_rfc3339(text)
            .map(|time| Self(time.with_timezone(&Utc)))
            .map_err(|_| NotATime)
    }
}

impl Serialize for Time {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for Time {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = std::borrow::Cow::<'_, str>::deserialize(deserializer)?;
        text.parse().map_err(D::Error::custom)
    }
}

/// # Panics
///
/// Where the sum is past the last time there is, over 200,000 years on.
impl Add<Duration> for Time {
    type Output = Self;

    fn add(self, by: Duration) -> Self {
        Self(self.0 + by)
    }
}

/// # Panics
///
/// As [`Add`] does.
impl AddAssign<Duration> for Time {
    fn add_assign(&mut self, by: Duration) {
        *self = *self + by;
    }
}

/// # Panics
///
/// Where the difference is before the first time there is.
impl Sub<Duration> for Time {
    type Output = Self;

    fn sub(self, by: Duration) -> Self {
        Self(self.0 - by)
    }
}

/// How long after `earlier` this is, and nothing where it is not after it.
impl Sub for Time {
    type Output = Duration;

    fn sub(self, earlier: Self) -> Duration {
        (self.0 - earlier.0).to_std().unwrap_or_default()
    }
}

/// `timestamptz`, which keeps a time to the microsecond.
#[cfg(feature = "postgres")]
mod stored {
    use chrono::{DateTime, Utc};
    use sqlx::{
        encode::IsNull,
        error::BoxDynError,
        postgres::{PgArgumentBuffer, PgHasArrayType, PgTypeInfo, PgValueRef},
        Decode, Encode, Postgres, Type,
    };

    use super::Time;

    impl Type<Postgres> for Time {
        fn type_info() -> PgTypeInfo {
            <DateTime<Utc> as Type<Postgres>>::type_info()
        }

        fn compatible(ty: &PgTypeInfo) -> bool {
            <DateTime<Utc> as Type<Postgres>>::compatible(ty)
        }
    }

    impl PgHasArrayType for Time {
        fn array_type_info() -> PgTypeInfo {
            <DateTime<Utc> as PgHasArrayType>::array_type_info()
        }
    }

    impl Encode<'_, Postgres> for Time {
        fn encode_by_ref(&self, buffer: &mut PgArgumentBuffer) -> Result<IsNull, BoxDynError> {
            // Cut here, since sqlx cuts toward 2000 and a digest cuts down.
            <DateTime<Utc> as Encode<Postgres>>::encode_by_ref(&self.to_micros().0, buffer)
        }

        fn size_hint(&self) -> usize {
            <DateTime<Utc> as Encode<Postgres>>::size_hint(&self.0)
        }
    }

    impl<'r> Decode<'r, Postgres> for Time {
        fn decode(value: PgValueRef<'r>) -> Result<Self, BoxDynError> {
            <DateTime<Utc> as Decode<Postgres>>::decode(value).map(Time)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn time(text: &str) -> Time {
        text.parse().unwrap()
    }

    /// One time as each form writes it: JSON, Trace's, Engram's, to the
    /// microsecond, and to the second. **These are rows people have on disk**:
    /// where one fails, change the code.
    const FORMS: [[&str; 5]; 6] = [
        [
            "2026-12-28T14:00:00Z",
            "2026-12-28T14:00:00+00:00",
            "2026-12-28T14:00:00.000000000Z",
            "2026-12-28T14:00:00.000000Z",
            "2026-12-28T14:00:00Z",
        ],
        [
            "2026-12-28T14:00:00.500Z",
            "2026-12-28T14:00:00.500+00:00",
            "2026-12-28T14:00:00.500000000Z",
            "2026-12-28T14:00:00.500000Z",
            "2026-12-28T14:00:00Z",
        ],
        [
            "2026-12-28T14:00:00.123450Z",
            "2026-12-28T14:00:00.123450+00:00",
            "2026-12-28T14:00:00.123450000Z",
            "2026-12-28T14:00:00.123450Z",
            "2026-12-28T14:00:00Z",
        ],
        [
            "2026-12-28T14:00:00.123456789Z",
            "2026-12-28T14:00:00.123456789+00:00",
            "2026-12-28T14:00:00.123456789Z",
            "2026-12-28T14:00:00.123456Z",
            "2026-12-28T14:00:00Z",
        ],
        [
            "1969-12-31T23:59:59.999999999Z",
            "1969-12-31T23:59:59.999999999+00:00",
            "1969-12-31T23:59:59.999999999Z",
            "1969-12-31T23:59:59.999999Z",
            "1969-12-31T23:59:59Z",
        ],
        [
            "0001-01-01T00:00:00Z",
            "0001-01-01T00:00:00+00:00",
            "0001-01-01T00:00:00.000000000Z",
            "0001-01-01T00:00:00.000000Z",
            "0001-01-01T00:00:00Z",
        ],
    ];

    #[test]
    fn each_form_is_the_one_on_disk_and_reads_back() {
        for [json, trace, engram, micros, seconds] in FORMS {
            let read = time(json);
            assert_eq!(read.to_string(), json);
            assert_eq!(read.with_offset(), trace);
            assert_eq!(read.to_nanos_text(), engram);
            assert_eq!(read.to_micros_text(), micros);
            assert_eq!(read.to_seconds_text(), seconds);
            assert_eq!((time(trace), time(engram)), (read, read));
            assert_eq!(serde_json::to_string(&read).unwrap(), format!("\"{json}\""));
            assert_eq!(
                serde_json::from_str::<Time>(&format!("\"{json}\"")).unwrap(),
                read
            );
        }
    }

    /// Every time stored before this type was written by chrono's own.
    #[test]
    fn what_the_type_before_this_one_wrote_reads_the_same_and_the_reverse() {
        for [json, ..] in FORMS {
            let old: DateTime<Utc> = json.parse().unwrap();
            let new = Time(old);
            for (theirs, ours) in [
                (old.to_rfc3339(), new.with_offset()),
                (
                    old.to_rfc3339_opts(SecondsFormat::Nanos, true),
                    new.to_nanos_text(),
                ),
            ] {
                assert_eq!(theirs, ours);
                assert_eq!(time(&theirs), new);
                assert_eq!(DateTime::parse_from_rfc3339(&ours).unwrap(), old);
            }
            let theirs = serde_json::to_string(&old).unwrap();
            assert_eq!(theirs, serde_json::to_string(&new).unwrap());
            assert_eq!(serde_json::from_str::<Time>(&theirs).unwrap(), new);
            assert_eq!(serde_json::from_str::<DateTime<Utc>>(&theirs).unwrap(), old);
        }
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn a_row_the_type_before_this_one_wrote_reads_the_same_and_the_reverse() {
        crate::postgres::in_scratch_schema(|location| async move {
            let database = crate::postgres::Database::connect(&location).await.unwrap();
            for [json, _, _, micros, _] in FORMS {
                let new = time(json);
                let kept = time(micros);
                let mut open = database.begin().await.unwrap();
                let (theirs, ours, both): (Time, DateTime<Utc>, Vec<Time>) =
                    sqlx::query_as("SELECT $1::timestamptz, $2::timestamptz, $3::timestamptz[]")
                        .bind(kept.0)
                        .bind(new)
                        .bind(vec![new, kept])
                        .fetch_one(&mut *open)
                        .await
                        .unwrap();
                assert_eq!((theirs, ours), (kept, kept.0), "{json}");
                assert_eq!(both, [kept, kept], "{json}");
            }
        })
        .await;
    }

    #[test]
    fn a_stored_form_sorts_as_its_times_do() {
        let mut times: Vec<Time> = FORMS.iter().map(|[json, ..]| time(json)).collect();
        times.sort_unstable();
        for form in [Time::with_offset, Time::to_nanos_text] {
            let written: Vec<String> = times.iter().map(|one| form(*one)).collect();
            assert!(written.is_sorted(), "{written:?}");
        }
    }

    #[test]
    fn a_time_is_read_as_rfc_3339_and_nothing_looser() {
        let noon = time("2026-12-28T12:00:00Z");
        for same in [
            "2026-12-28t12:00:00z",
            "2026-12-28 12:00:00Z",
            "2026-12-28T06:00:00-06:00",
            "2026-12-29T01:30:00+13:30",
        ] {
            assert_eq!(time(same), noon, "{same}");
        }
        for wrong in [
            "",
            "2026-12-28",
            "2026-12-28T12:00",
            "2026-12-28T12Z",
            "2026-12-28T12:00:00",
            "20261228T120000Z",
            "2026-12-28T12:00:00Z[UTC]",
            "2026-12-28T12:00:00+0000",
            "2026-12-28T12:00:00Z ",
            "-000001-12-28T12:00:00Z",
            "+012026-12-28T12:00:00Z",
            "2026-02-30T12:00:00Z",
            "2026-12-28T24:00:00Z",
        ] {
            assert_eq!(wrong.parse::<Time>(), Err(NotATime), "{wrong}");
        }
    }

    #[test]
    fn a_time_is_cut_down_to_the_microsecond_before_1970_as_well() {
        for (fine, cut, micros) in [
            (
                "2026-12-28T14:00:00.123456789Z",
                "2026-12-28T14:00:00.123456Z",
                1_798_466_400_123_456,
            ),
            (
                "1969-12-31T23:59:59.999999999Z",
                "1969-12-31T23:59:59.999999Z",
                -1,
            ),
        ] {
            assert_eq!(time(fine).to_micros().to_string(), cut);
            assert_eq!(time(fine).as_micros(), micros);
        }
        let now = Time::now();
        assert_eq!(now.to_micros(), now);
    }

    #[test]
    fn durations_are_fixed_lengths_and_never_below_nothing() {
        let (early, late) = (
            time("2026-12-28T12:00:00Z"),
            time("2026-12-28T12:00:01.900Z"),
        );
        assert_eq!(late - early, Duration::from_millis(1900));
        assert_eq!(early - late, Duration::ZERO);
        assert_eq!(late.seconds_since(early), 1);
        assert_eq!(early.seconds_since(late), -1);
        assert_eq!(early + Duration::from_millis(1900), late);
        assert_eq!(late - Duration::from_millis(1900), early);
        assert_eq!(Time::from_seconds(0), Time::from_millis(0));
        assert_eq!(Time::from_millis(i64::MAX), None);
        assert_eq!(late.date(), "December 28, 2026");
        assert_eq!(time("2026-01-05T00:00:00Z").date(), "January 5, 2026");
    }
}
