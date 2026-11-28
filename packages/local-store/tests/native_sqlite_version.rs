//! Proves what the native build *actually* compiled, not what the manifests claim.
//!
//! RUSTSEC-2026-0459 / CVE-2026-119375 is a bug in the SQLite amalgamation, so the
//! only meaningful assertion is the version returned by the linked C library. A
//! manifest that says "sqlcipher" while the build lost the feature would pass every
//! static check and still ship an unencrypted database, so this also asserts that
//! SQLCipher is really in the binary.
//!
//! The expected versions are deliberately constants here rather than read from the
//! build graph: the point is to catch the graph being wrong.

use rusqlite::Connection;

/// First SQLite release containing the upstream fix for CVE-2026-119375.
const FIXED_SQLITE: (u32, u32, u32) = (3, 54, 0);

fn parse(version: &str) -> (u32, u32, u32) {
    let mut parts = version.trim().split('.').map(|p| {
        p.chars()
            .take_while(|c| c.is_ascii_digit())
            .collect::<String>()
            .parse::<u32>()
            .unwrap_or(0)
    });
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

#[test]
fn linked_sqlite_is_past_the_advisory() {
    let sqlite = rusqlite::version().to_string();
    let (major, minor, patch) = parse(&sqlite);
    println!(
        "sqlcipher compiler={} sqlite_version={} cipher_version={}",
        env!("CARGO_PKG_VERSION"),
        sqlite,
        cipher_version().unwrap_or_else(|| "<none>".into())
    );

    assert!(
        (major, minor, patch) >= FIXED_SQLITE,
        "linked SQLite {sqlite} is below the fixed line {}.{}.{} (RUSTSEC-2026-0459)",
        FIXED_SQLITE.0,
        FIXED_SQLITE.1,
        FIXED_SQLITE.2
    );

    // Encryption must be present: a plain-SQLite build would clear the advisory
    // and silently ship customer financial data unencrypted.
    let cipher = cipher_version()
        .expect("PRAGMA cipher_version returned nothing: this build has no SQLCipher");
    assert!(
        cipher.trim().starts_with('4'),
        "unexpected SQLCipher version {cipher}, expected 4.x"
    );
}

fn cipher_version() -> Option<String> {
    let conn = Connection::open_in_memory().ok()?;
    let value: Option<String> = conn
        .query_row("PRAGMA cipher_version", [], |row| row.get(0))
        .ok()?;
    value.filter(|v| !v.trim().is_empty())
}
