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
    for bad in ["2026-11-280", "26-11-28", "2026/11/28", "2026-1-28", "2026-11-2 "] {
        assert!(valid_day(&conn, bad).is_err(), "expected {bad:?} to be rejected");
    }
}

#[test]
fn past_business_day_is_accepted() {
    let conn = Connection::open_in_memory().unwrap();
    assert!(valid_day(&conn, "2026-11-28").is_ok());
}
