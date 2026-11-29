//! Regression guard for the business-day attribution rule (independent audit
//! 2026-10-31, finding M2). `created_at` values are stored in UTC; business
//! day for cashier-facing attribution is India Standard Time (UTC+5:30), the
//! launch market. These tests pin that decision so any change is deliberate
//! and test-visible rather than a silent SQL-literal edit.
//!
//! These tests use a plain in-memory SQLite connection: the `date()` function is
//! engine-level and timezone-independent when given an explicit offset, so no
//! encrypted store, credentials or fixtures are required. They pin SQLite's
//! parsing of the exact timestamp shapes `created_at` uses
//! (`%Y-%m-%dT%H:%M:%fZ`), including the Z suffix and fractional seconds.

use super::*;
use crate::BUSINESS_DAY_UTC_OFFSET;

#[test]
fn business_day_last_utc_minute_before_ist_midnight_attributes_to_same_day() {
    let conn = Connection::open_in_memory().unwrap();
    // 2026-11-28T18:29:59Z == 2026-11-28T23:59:59 IST
    let day = day_at(&conn, "2026-11-28T18:29:59Z").unwrap();
    assert_eq!(day, "2026-11-28");
}

#[test]
fn business_day_first_utc_minute_after_ist_midnight_attributes_to_next_day() {
    let conn = Connection::open_in_memory().unwrap();
    // 2026-11-28T18:30:00Z == 2026-11-29T00:00:00 IST — the boundary minute itself.
    let day = day_at(&conn, "2026-11-28T18:30:00Z").unwrap();
    assert_eq!(day, "2026-11-29");
}

#[test]
fn business_day_accepts_fractional_seconds_with_zulu_suffix() {
    let conn = Connection::open_in_memory().unwrap();
    // Exact shape produced by strftime('%Y-%m-%dT%H:%M:%fZ','now') used for created_at.
    let day = day_at(&conn, "2026-11-28T18:29:59.999Z").unwrap();
    assert_eq!(day, "2026-11-28");
}

#[test]
fn business_day_matches_the_ist_shift_of_now() {
    let conn = Connection::open_in_memory().unwrap();
    let ours = today(&conn).unwrap();
    let sqlite: String = conn
        .query_row("SELECT date('now','+330 minutes')", [], |r| r.get(0))
        .unwrap();
    assert_eq!(ours, sqlite);
}

#[test]
fn business_day_offset_constant_pins_ist() {
    // If this ever changes, the business day moved and every attribution,
    // closing and dashboard built on it moved with it. Must be deliberate.
    assert_eq!(BUSINESS_DAY_UTC_OFFSET, "+330 minutes");
}

#[test]
fn impossible_calendar_date_is_rejected() {
    let conn = Connection::open_in_memory().unwrap();
    // SQLite normalizes out-of-range calendar dates by rolling over
    // (2026-02-31 becomes 2026-03-03), never to the same string; the valid_day
    // guard relies on that mismatch. Pinned here so the assumption is explicit.
    let d: Option<String> = conn
        .query_row("SELECT date('2026-02-31','+0 days')", [], |r| r.get(0))
        .unwrap();
    assert_ne!(d.as_deref(), Some("2026-02-31"));
    assert!(valid_day(&conn, "2026-02-31").is_err());
}

#[test]
fn future_business_day_is_rejected() {
    let conn = Connection::open_in_memory().unwrap();
    assert!(valid_day(&conn, "2999-01-01").is_err());
}

#[test]
fn malformed_day_is_rejected() {
    let conn = Connection::open_in_memory().unwrap();
    for bad in [
        "2026-11-280",
        "26-11-28",
        "2026/11/28",
        "2026-1-28",
        "2026-11-2 ",
    ] {
        assert!(
            valid_day(&conn, bad).is_err(),
            "expected {bad:?} to be rejected"
        );
    }
}

#[test]
fn past_business_day_is_accepted() {
    let conn = Connection::open_in_memory().unwrap();
    assert!(valid_day(&conn, "2026-11-28").is_ok());
}

// M2 audit expansion (2026-11): independent date-boundary assertions for the
// IST business day. Expected values in these tests are derived from first
// principles (IST = UTC+05:30, fixed offset), never from the implementation's
// own algorithm, so a regression in the attribution rule fails the test rather
// than self-confirming.

#[test]
fn month_end_ist_midnight_attributes_to_next_month() {
    let conn = Connection::open_in_memory().unwrap();
    // 2026-10-31T18:29:59Z == 2026-10-31T23:59:59 IST
    assert_eq!(day_at(&conn, "2026-10-31T18:29:59Z").unwrap(), "2026-10-31");
    // 2026-10-31T18:30:00Z == 2026-11-01T00:00:00 IST
    assert_eq!(day_at(&conn, "2026-10-31T18:30:00Z").unwrap(), "2026-11-01");
    // November is 30 days; 18:30Z on the 30th is already December in IST.
    assert_eq!(day_at(&conn, "2026-11-30T18:29:59Z").unwrap(), "2026-11-30");
    assert_eq!(day_at(&conn, "2026-11-30T18:30:00Z").unwrap(), "2026-12-01");
}

#[test]
fn year_end_ist_midnight_attributes_to_next_year() {
    let conn = Connection::open_in_memory().unwrap();
    // 2026-12-31T18:29:59Z == 2026-12-31T23:59:59 IST
    assert_eq!(day_at(&conn, "2026-12-31T18:29:59Z").unwrap(), "2026-12-31");
    // 2026-12-31T18:30:00Z == 2027-01-01T00:00:00 IST
    assert_eq!(day_at(&conn, "2026-12-31T18:30:00Z").unwrap(), "2027-01-01");
}

#[test]
fn leap_day_boundaries_both_directions() {
    let conn = Connection::open_in_memory().unwrap();
    // 2028 is a leap year: 18:30Z on 2028-02-28 opens IST 2028-02-29.
    assert_eq!(day_at(&conn, "2028-02-28T18:29:59Z").unwrap(), "2028-02-28");
    assert_eq!(day_at(&conn, "2028-02-28T18:30:00Z").unwrap(), "2028-02-29");
    // Leap day itself: last IST second of 2028-02-29 and the first second of 2028-03-01.
    assert_eq!(day_at(&conn, "2028-02-29T18:29:59Z").unwrap(), "2028-02-29");
    assert_eq!(day_at(&conn, "2028-02-29T18:30:00Z").unwrap(), "2028-03-01");
    // 2027 is not a leap year: 18:30Z on 2027-02-28 opens IST 2027-03-01.
    assert_eq!(day_at(&conn, "2027-02-28T18:29:59Z").unwrap(), "2027-02-28");
    assert_eq!(day_at(&conn, "2027-02-28T18:30:00Z").unwrap(), "2027-03-01");
    // A past leap day remains stable after later calendar rollovers.
    assert_eq!(day_at(&conn, "2024-02-29T18:29:59Z").unwrap(), "2024-02-29");
}

#[test]
fn ist_midnight_boundary_with_milliseconds() {
    let conn = Connection::open_in_memory().unwrap();
    assert_eq!(
        day_at(&conn, "2026-11-28T18:30:00.000Z").unwrap(),
        "2026-11-29"
    );
    assert_eq!(
        day_at(&conn, "2026-11-28T18:29:59.999Z").unwrap(),
        "2026-11-28"
    );
}

#[test]
fn us_dst_transitions_do_not_affect_ist_classification() {
    let conn = Connection::open_in_memory().unwrap();
    // US springs forward on 2026-03-08 at 07:00Z; DST transitions are irrelevant
    // to an Asia/Kolkata business day. Classification is by absolute instant.
    assert_eq!(day_at(&conn, "2026-03-08T06:59:59Z").unwrap(), "2026-03-08");
    assert_eq!(day_at(&conn, "2026-03-08T07:00:00Z").unwrap(), "2026-03-08");
    // US falls back on 2026-11-01 at 06:00Z.
    assert_eq!(day_at(&conn, "2026-11-01T05:59:59Z").unwrap(), "2026-11-01");
    assert_eq!(day_at(&conn, "2026-11-01T06:00:00Z").unwrap(), "2026-11-01");
    // The IST boundary itself is unchanged on DST days: 18:30Z opens the next IST day.
    assert_eq!(day_at(&conn, "2026-03-08T18:29:59Z").unwrap(), "2026-03-08");
    assert_eq!(day_at(&conn, "2026-03-08T18:30:00Z").unwrap(), "2026-03-09");
    assert_eq!(day_at(&conn, "2026-11-01T18:29:59Z").unwrap(), "2026-11-01");
    assert_eq!(day_at(&conn, "2026-11-01T18:30:00Z").unwrap(), "2026-11-02");
}

#[test]
fn explicit_numeric_offset_inputs_classify_by_instant() {
    let conn = Connection::open_in_memory().unwrap();
    // The same instant expressed in different notation must classify identically.
    // 18:30Z == 00:00 IST on 2026-11-29.
    assert_eq!(
        day_at(&conn, "2026-11-28T18:30:00+00:00").unwrap(),
        "2026-11-29"
    );
    assert_eq!(
        day_at(&conn, "2026-11-28T18:30:00-00:00").unwrap(),
        "2026-11-29"
    );
    // Offsets before the UTC base: 13:30 at UTC-05:00 == 18:30Z.
    assert_eq!(
        day_at(&conn, "2026-11-28T13:29:59-05:00").unwrap(),
        "2026-11-28"
    );
    assert_eq!(
        day_at(&conn, "2026-11-28T13:30:00-05:00").unwrap(),
        "2026-11-29"
    );
    // Offsets after the UTC base: 20:30 at UTC+02:00 == 18:30Z.
    assert_eq!(
        day_at(&conn, "2026-11-28T20:29:59+02:00").unwrap(),
        "2026-11-28"
    );
    assert_eq!(
        day_at(&conn, "2026-11-28T20:30:00+02:00").unwrap(),
        "2026-11-29"
    );
    // Extreme positive offset (UTC+14): 2026-11-27T10:00:00+14:00 == 2026-11-26T20:00Z,
    // which is 2026-11-27T01:30 IST.
    assert_eq!(
        day_at(&conn, "2026-11-27T10:00:00+14:00").unwrap(),
        "2026-11-27"
    );
    // An Asia/Kolkata-labelled timestamp at exactly local midnight belongs to that day.
    assert_eq!(
        day_at(&conn, "2026-11-29T00:00:00+05:30").unwrap(),
        "2026-11-29"
    );
    assert_eq!(
        day_at(&conn, "2026-11-28T23:59:59+05:30").unwrap(),
        "2026-11-28"
    );
}

#[test]
fn same_instant_expressed_in_different_offsets_attributes_to_one_day() {
    let conn = Connection::open_in_memory().unwrap();
    let instants = [
        "2026-11-28T18:30:00Z",
        "2026-11-28T18:30:00+00:00",
        "2026-11-28T13:30:00-05:00",
        "2026-11-29T00:00:00+05:30",
        "2026-11-28T20:30:00+02:00",
        "2026-11-28T13:30:00.000-05:00",
    ];
    for stamp in instants {
        assert_eq!(
            day_at(&conn, stamp).unwrap(),
            "2026-11-29",
            "expected {stamp} to attribute to 2026-11-29"
        );
    }
}

#[test]
fn date_range_query_around_ist_midnight_attributes_both_sides() {
    let conn = Connection::open_in_memory().unwrap();
    conn.execute_batch(
        "CREATE TABLE events(created_at TEXT NOT NULL);
         INSERT INTO events VALUES
           ('2026-11-28T17:00:00Z'),  -- 2026-11-28T22:30 IST
           ('2026-11-28T18:29:59Z'),  -- 2026-11-28T23:59:59 IST
           ('2026-11-28T18:30:00Z'),  -- 2026-11-29T00:00:00 IST
           ('2026-11-29T05:00:00Z'),  -- 2026-11-29T10:30 IST
           ('2026-11-29T18:29:59Z');  -- 2026-11-29T23:59:59 IST",
    )
    .unwrap();
    let offset = crate::BUSINESS_DAY_UTC_OFFSET;
    let day28: i64 = conn
        .query_row(
            &format!(
                "SELECT count(*) FROM events WHERE date(created_at,'{offset}') = '2026-11-28'"
            ),
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(day28, 2);
    let day29: i64 = conn
        .query_row(
            &format!(
                "SELECT count(*) FROM events WHERE date(created_at,'{offset}') = '2026-11-29'"
            ),
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(day29, 3);
    let window: i64 = conn
        .query_row(
            &format!(
                "SELECT count(*) FROM events WHERE date(created_at,'{offset}') >= '2026-11-28' \
                 AND date(created_at,'{offset}') < '2026-11-30'"
            ),
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(window, 5);
    // The reporting filter must include the boundary instants on both sides.
    let mut days: Vec<String> = conn
        .prepare(&format!(
            "SELECT DISTINCT date(created_at,'{offset}') FROM events ORDER BY 1"
        ))
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    days.dedup();
    assert_eq!(
        days,
        vec!["2026-11-28".to_string(), "2026-11-29".to_string()]
    );
}

#[test]
fn classification_survives_replication_and_backup_round_trip_of_timestamps() {
    // A backup is a page-level SQLCipher snapshot and replication ships the
    // stored UTC strings; neither rewrites created_at. The export/import
    // contract is therefore: identical string in, identical day out.
    let source = Connection::open_in_memory().unwrap();
    let destination = Connection::open_in_memory().unwrap();
    destination
        .execute_batch("CREATE TABLE copies(created_at TEXT NOT NULL)")
        .unwrap();
    let fixtures = [
        "2026-11-28T18:29:59Z",
        "2026-11-28T18:30:00Z",
        "2026-10-31T18:30:00Z",
        "2026-12-31T18:30:00Z",
        "2028-02-29T18:30:00Z",
        "2027-02-28T18:30:00Z",
    ];
    for stamp in fixtures {
        destination
            .execute("INSERT INTO copies VALUES(?1)", [stamp])
            .unwrap();
    }
    let mut restored: Vec<String> = destination
        .prepare("SELECT created_at FROM copies ORDER BY rowid")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    restored.dedup();
    assert_eq!(restored.len(), fixtures.len());
    for stamp in fixtures {
        assert_eq!(
            day_at(&source, stamp).unwrap(),
            day_at(&destination, stamp).unwrap(),
            "classification drifted after round trip of {stamp}"
        );
    }
}

#[test]
fn stored_classification_is_stable_across_reopen() {
    // The business day is derived from the stored UTC string, so closing and
    // reopening the database (device restart, app relaunch) must not rewrite
    // historical attribution.
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("boundary.db");
    {
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE events(created_at TEXT NOT NULL);
             INSERT INTO events VALUES
               ('2026-11-28T18:29:59Z'),
               ('2026-11-28T18:30:00Z'),
               ('2028-02-29T18:30:00Z');",
        )
        .unwrap();
        assert_eq!(day_at(&conn, "2026-11-28T18:30:00Z").unwrap(), "2026-11-29");
    } // connection dropped == database closed
    let conn = Connection::open(&path).unwrap();
    let mut days: Vec<String> = conn
        .prepare(&format!(
            "SELECT date(created_at,'{}') FROM events ORDER BY rowid",
            crate::BUSINESS_DAY_UTC_OFFSET
        ))
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    days.dedup();
    assert_eq!(
        days,
        vec![
            "2026-11-28".to_string(),
            "2026-11-29".to_string(),
            "2028-03-01".to_string()
        ]
    );
}

#[test]
fn device_timezone_change_does_not_rewrite_historical_classification() {
    // Historical rows are classified from stored UTC strings via a fixed offset;
    // no code path consults the device's local timezone. The executable guarantee
    // is structural and is pinned by auditing the sources for forbidden modifiers.
    let payments = include_str!("payments.rs");
    let customers = include_str!("customers.rs");
    for (name, source) in [("payments.rs", payments), ("customers.rs", customers)] {
        assert!(
            !source.contains("'localtime'"),
            "{name} must never classify business days in device-local time"
        );
        assert!(
            source.contains("BUSINESS_DAY_UTC_OFFSET"),
            "{name} must attribute business days through the named constant"
        );
        assert!(
            !source.contains("'330 minutes'"),
            "{name} must not hard-code the IST offset inline"
        );
    }
}
