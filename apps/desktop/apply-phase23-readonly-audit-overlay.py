"""Apply audit-only, read-only support to the verified 0.3.0 source checkout.

The immutable installer must be built and version-checked before this overlay is
applied. It only changes the temporary native review bridge, never the product
source used to build the baseline installer.
"""
from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

BASELINE = "0a9ec374b3a8d877c6332f33d5ba1d23e5f8c0f9"


def replace_once(path: Path, old: str, new: str) -> None:
    content = path.read_text(encoding="utf-8")
    count = content.count(old)
    if count != 1:
        raise SystemExit(f"Expected one read-only overlay anchor in {path}, found {count}")
    path.write_text(content.replace(old, new, 1), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline_root", type=Path)
    args = parser.parse_args()
    root = args.baseline_root.resolve()
    head = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD"], text=True).strip()
    if head != BASELINE:
        raise SystemExit(f"Refusing to overlay non-immutable source: {head}")

    lib = root / "packages/local-store/src/lib.rs"
    replace_once(
        lib,
        "use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};",
        "use rusqlite::{params, Connection, OpenFlags, OptionalExtension, TransactionBehavior};",
    )
    replace_once(
        lib,
        """        Self::open_secret(path, key)
    }

    // Only validated encrypted staging archives may use a recovery passphrase.""",
        """        Self::open_secret(path, key)
    }

    /// Open only an exact-version encrypted workspace without migrations or writes.
    pub fn open_read_only(path: &Path, key: &str) -> Result<Self, StoreError> {
        if key.len() != 64 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(StoreError::InvalidKey);
        }
        let mut db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        db.busy_timeout(Duration::from_secs(5))?;
        db.pragma_update(None, "key", key)?;
        let cipher: Option<String> = db
            .query_row("PRAGMA cipher_version", [], |row| row.get(0))
            .optional()?;
        if cipher.as_deref().unwrap_or("").is_empty() {
            return Err(StoreError::EncryptionUnavailable);
        }
        // Force decryption of a real schema page before any audit query.
        let _: i64 = db.query_row("SELECT count(*) FROM sqlite_master", [], |row| row.get(0))?;
        let version: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version != SCHEMA_VERSION {
            return Err(StoreError::Database(rusqlite::Error::InvalidQuery));
        }
        Ok(Self(db, None))
    }

    // Only validated encrypted staging archives may use a recovery passphrase.""",
    )

    access = root / "packages/local-store/src/access.rs"
    replace_once(
        access,
        """    pub fn login(&mut self, username: &str, password: &str) -> Result<AccessStatus, StoreError> {
""",
        """    /// Authenticate an audit session without changing retry counters or audit rows.
    /// The caller must hold a read-only Store connection; role/scope checks remain
    /// the same ones used by `read_local_retail` in the production Workspace API.
    pub fn login_read_only(&mut self, username: &str, password: &str) -> Result<AccessStatus, StoreError> {
        self.store.1 = None;
        if password.len() > 512 {
            return Err(StoreError::InvalidPassword);
        }
        let username = identity::username(username)?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| StoreError::AccessUnavailable)?
            .as_secs() as i64;
        let tx = self.store.0.unchecked_transaction()?;
        let scope = identity::scope(&tx)?;
        let global_retry: i64 = tx.query_row(
            "SELECT retry_after FROM workspace_access WHERE singleton=1",
            [],
            |row| row.get(0),
        )?;
        if now < global_retry {
            return Err(StoreError::RateLimited);
        }
        let row: Option<(String, String, String, bool, i64)> = tx
            .query_row(
                "SELECT id,password_hash,role,enabled,retry_after FROM local_principals WHERE username=?1",
                [&username],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .optional()?;
        let Some((id, password_hash, role, enabled, retry_after)) = row else {
            return Err(StoreError::IncorrectPassword);
        };
        if now < retry_after {
            return Err(StoreError::RateLimited);
        }
        if role != "owner" || !enabled || !verify_password(password, &password_hash)? {
            return Err(StoreError::IncorrectPassword);
        }
        let principal = identity::principal(&tx, &id)?;
        if !principal.role.allows(Permission::Sell) {
            return Err(StoreError::Forbidden);
        }
        let session = identity::session(&tx, scope, &principal)?;
        tx.commit()?;
        self.store.1 = Some(session);
        self.last_activity.set(Instant::now());
        self.status()
    }

    pub fn login(&mut self, username: &str, password: &str) -> Result<AccessStatus, StoreError> {
""",
    )

    device = root / "packages/local-store/src/device.rs"
    replace_once(
        device,
        """pub fn initialize(directory: &Path) -> Result<Store, String> {
""",
        """/// Open an existing workspace through the OS keychain without provisioning,
/// creating directories, taking a write lock, or running schema migrations.
pub fn initialize_read_only(directory: &Path) -> Result<Store, String> {
    let path = directory.join("workspace.db");
    if !path.is_file() {
        return Err("The installed encrypted workspace is missing.".into());
    }
    let vault = keyring::Entry::new("com.sornio.localreview", "workspace-database")
        .map_err(|_| "The device credential store could not be opened.".to_string())?;
    let key = Zeroizing::new(
        vault.get_password()
            .map_err(|_| "The existing workspace key is unavailable; no key was created.".to_string())?,
    );
    Store::open_read_only(&path, &key).map_err(|error| error.to_string())
}

pub fn initialize(directory: &Path) -> Result<Store, String> {
""",
    )

    bridge = root / "packages/local-store/examples/cashier_review_bridge.rs"
    replace_once(
        bridge,
        """        "unlock_workspace" => serde_json::to_value(w.login(
            &argument::<String>(a, "username")?,
            &argument::<String>(a, "password")?,
        )?)?,""",
        """        "unlock_workspace" => {
            let username = argument::<String>(a, "username")?;
            let password = argument::<String>(a, "password")?;
            let status = if std::env::var_os("SORNIO_REVIEW_READONLY_AUDIT").is_some() {
                w.login_read_only(&username, &password)?
            } else {
                w.login(&username, &password)?
            };
            serde_json::to_value(status)?
        },""",
    )
    replace_once(
        bridge,
        """    let path = std::env::args_os()
        .nth(1)
        .expect("Synthetic review database path required");""",
        """    let read_only_audit = std::env::args_os()
        .any(|arg| arg == std::ffi::OsStr::new("--phase23-readonly-audit"));
    if read_only_audit {
        if std::env::var_os("SORNIO_REVIEW_DEVICE_DIR").is_none() {
            eprintln!("bridge: read-only audit requires the OS-backed workspace directory");
            std::process::exit(3);
        }
        std::env::set_var("SORNIO_REVIEW_READONLY_AUDIT", "1");
    }
    let path = if read_only_audit {
        std::ffi::OsString::new()
    } else {
        std::env::args_os()
            .nth(1)
            .expect("Synthetic review database path required")
    };""",
    )
    replace_once(
        bridge,
        """                match sornio_local_store::device::initialize(std::path::Path::new(&directory)) {
""",
        """                let open = if read_only_audit {
                    sornio_local_store::device::initialize_read_only(std::path::Path::new(&directory))
                } else {
                    sornio_local_store::device::initialize(std::path::Path::new(&directory))
                };
                match open {
""",
    )
    replace_once(
        bridge,
        """        let input: Call = serde_json::from_str(&line.unwrap()).unwrap();
        let output = match call(&mut workspace, input) {""",
        """        let input: Call = serde_json::from_str(&line.unwrap()).unwrap();
        if read_only_audit && ![
            "workspace_access_status", "unlock_workspace", "read_local_session", "read_local_retail",
        ].contains(&input.command.as_str()) {
            println!("{}", json!({"ok":false,"error":{"code":"read_only","message":"The Phase 23 auditor permits only authorized read operations."}}));
            io::stdout().flush().unwrap();
            continue;
        }
        let output = match call(&mut workspace, input) {""",
    )

    # The overlay is deliberately recorded outside the immutable source tree.
    overlay_record = {
        "baselineCommit": head,
        "mode": "read-only audit bridge only; baseline installer already built from pristine source",
        "schemaVersion": 23,
        "sqliteOpenFlag": "SQLITE_OPEN_READ_ONLY",
        "allowedCommands": ["workspace_access_status", "unlock_workspace", "read_local_session", "read_local_retail"],
    }
    (root / "phase23-readonly-audit-overlay.json").write_text(
        json.dumps(overlay_record, indent=2) + "\n", encoding="utf-8",
    )
    print("Applied read-only Phase 23 audit overlay to the temporary baseline bridge only.")


if __name__ == "__main__":
    main()
