//! Non-financial per-PC interface preferences (UI language and appearance).
//!
//! Preferences live in two single-value sidecar files in the application data
//! directory — never in browser storage and never inside the encrypted
//! financial database. Shared by the Tauri command boundary and the native
//! review bridge so validation, bounded reads and atomic replacement behave
//! identically in the installed app and in native verification.

use crate::StoreError;
use std::fs;
use std::path::Path;

pub const UI_LANGUAGE_FILE: &str = "ui-language.txt";
/// Must stay in sync with `LANGUAGE_CODES` in apps/desktop/src/i18n/registry.ts.
/// The desktop i18n verification script asserts the two lists are identical.
pub const UI_LANGUAGE_CODES: &[&str] = &[
    "en", "as", "bn", "brx", "doi", "gu", "hi", "kn", "ks", "kok", "mai", "ml", "mni", "mr", "ne",
    "or", "pa", "sa", "sat", "sd", "ta", "te", "ur",
];

pub const UI_APPEARANCE_FILE: &str = "ui-appearance.txt";
/// Interface appearance choices: `system` follows the OS light/dark preference;
/// `light` and `dark` are explicit overrides. Must stay in sync with
/// `AppearanceMode` in apps/desktop/src/appearance.ts.
pub const UI_APPEARANCE_CODES: &[&str] = &["system", "light", "dark"];

/// Each sidecar holds one short ASCII code (at most 6 bytes today). A file
/// larger than this is corruption or a misplaced file, not a preference: refuse
/// it before allocating a read buffer so damaged data recovers safely.
const MAX_PREFERENCE_BYTES: u64 = 64;

pub fn validate_language(language: &str) -> Result<(), StoreError> {
    if UI_LANGUAGE_CODES.contains(&language) {
        Ok(())
    } else {
        Err(StoreError::InvalidUiLanguage)
    }
}

pub fn validate_appearance(appearance: &str) -> Result<(), StoreError> {
    if UI_APPEARANCE_CODES.contains(&appearance) {
        Ok(())
    } else {
        Err(StoreError::InvalidUiAppearance)
    }
}

fn normalize(raw: &str, allowed: &[&str]) -> Option<String> {
    // Disk reads tolerate a UTF-8 BOM or trailing newline from an external
    // editor, then still require an exact registered code. IPC writes use the
    // strict `validate_*` functions above and accept no surrounding whitespace.
    let code = raw.trim_start_matches('\u{feff}').trim();
    if allowed.contains(&code) {
        Some(code.to_string())
    } else {
        None
    }
}

pub fn normalize_language(raw: &str) -> Option<String> {
    normalize(raw, UI_LANGUAGE_CODES)
}

pub fn normalize_appearance(raw: &str) -> Option<String> {
    normalize(raw, UI_APPEARANCE_CODES)
}

fn read_at(path: &Path, allowed: &[&str]) -> Option<String> {
    let metadata = fs::symlink_metadata(path).ok()?;
    if !metadata.is_file() || metadata.len() > MAX_PREFERENCE_BYTES {
        return None;
    }
    let raw = fs::read_to_string(path).ok()?;
    normalize(&raw, allowed)
}

pub fn read_language_at(path: &Path) -> Option<String> {
    read_at(path, UI_LANGUAGE_CODES)
}

pub fn read_appearance_at(path: &Path) -> Option<String> {
    read_at(path, UI_APPEARANCE_CODES)
}

fn write_atomic(path: &Path, value: &str) -> Result<(), StoreError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| StoreError::UiPreferenceStorage)?;
    }
    let temporary = path.with_extension("txt.partial");
    fs::write(&temporary, value.as_bytes()).map_err(|_| StoreError::UiPreferenceStorage)?;
    if fs::rename(&temporary, path).is_err() {
        let _ = fs::remove_file(&temporary);
        return Err(StoreError::UiPreferenceStorage);
    }
    Ok(())
}

/// Validate and persist a language code to `path`.
pub fn write_language_at(path: &Path, language: &str) -> Result<(), StoreError> {
    validate_language(language)?;
    write_atomic(path, language)
}

/// Validate and persist an appearance code to `path`.
pub fn write_appearance_at(path: &Path, appearance: &str) -> Result<(), StoreError> {
    validate_appearance(appearance)?;
    write_atomic(path, appearance)
}

pub fn read_language_in(directory: &Path) -> Option<String> {
    read_language_at(&directory.join(UI_LANGUAGE_FILE))
}

pub fn write_language_in(directory: &Path, language: &str) -> Result<(), StoreError> {
    write_language_at(&directory.join(UI_LANGUAGE_FILE), language)
}

pub fn read_appearance_in(directory: &Path) -> Option<String> {
    read_appearance_at(&directory.join(UI_APPEARANCE_FILE))
}

pub fn write_appearance_in(directory: &Path, appearance: &str) -> Result<(), StoreError> {
    write_appearance_at(&directory.join(UI_APPEARANCE_FILE), appearance)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_registered_code_round_trips_and_overwrites_atomically() {
        let dir = tempfile::tempdir().unwrap();
        let appearance_partial = dir
            .path()
            .join(UI_APPEARANCE_FILE)
            .with_extension("txt.partial");
        for code in UI_APPEARANCE_CODES {
            write_appearance_in(dir.path(), code).unwrap();
            assert_eq!(read_appearance_in(dir.path()).as_deref(), Some(*code));
            assert!(!appearance_partial.exists(), "leftover partial for {code}");
        }
        for code in UI_LANGUAGE_CODES {
            write_language_in(dir.path(), code).unwrap();
            assert_eq!(read_language_in(dir.path()).as_deref(), Some(*code));
        }
        assert_eq!(UI_LANGUAGE_CODES.len(), 23);
        assert_eq!(UI_APPEARANCE_CODES, &["system", "light", "dark"]);
    }

    #[test]
    fn strict_ipc_validation_rejects_malformed_values_without_touching_disk() {
        let dir = tempfile::tempdir().unwrap();
        write_appearance_in(dir.path(), "light").unwrap();
        for bad in [
            "",
            "DARK",
            " dark",
            "dark ",
            "dark\n",
            "dark\r\n",
            "auto",
            "../evil",
            "dark\0",
            "\u{feff}dark",
        ] {
            let result = write_appearance_in(dir.path(), bad);
            assert!(matches!(result, Err(StoreError::InvalidUiAppearance)));
            assert_eq!(read_appearance_in(dir.path()).as_deref(), Some("light"));
        }
        for bad in ["", "EN", "en ", "../etc", "en\0", "xx", "en-US"] {
            let result = write_language_in(dir.path(), bad);
            assert!(matches!(result, Err(StoreError::InvalidUiLanguage)));
            assert_eq!(read_language_in(dir.path()), None);
        }
    }

    #[test]
    fn missing_corrupted_binary_or_oversized_files_recover_safely() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(UI_APPEARANCE_FILE);
        assert_eq!(read_appearance_at(&path), None, "missing defaults");
        fs::create_dir(&path).unwrap();
        assert_eq!(
            read_appearance_at(&path),
            None,
            "directory is not a preference"
        );
        fs::remove_dir(&path).unwrap();

        for corrupt in ["not-a-mode", "", "   ", "dark\nlight", "system,dark"] {
            fs::write(&path, corrupt).unwrap();
            assert_eq!(read_appearance_at(&path), None, "accepted {corrupt:?}");
        }
        fs::write(&path, [0xff, 0xfe, 0x00, 0x41]).unwrap();
        assert_eq!(read_appearance_at(&path), None, "invalid UTF-8");
        let oversized = vec![b'd'; (MAX_PREFERENCE_BYTES + 1) as usize];
        fs::write(&path, oversized).unwrap();
        assert_eq!(read_appearance_at(&path), None, "oversized file");

        // A crashed earlier write leaves only a .partial file; it is ignored.
        let partial = path.with_extension("txt.partial");
        fs::remove_file(&path).unwrap();
        fs::write(&partial, "dark").unwrap();
        assert_eq!(read_appearance_at(&path), None);

        // BOM + CRLF from an external editor still resolves to a known code.
        fs::write(&path, "\u{feff}dark\r\n").unwrap();
        assert_eq!(read_appearance_at(&path).as_deref(), Some("dark"));

        // A valid save after corruption recovers cleanly and replaces .partial.
        write_appearance_at(&path, "light").unwrap();
        assert_eq!(read_appearance_at(&path).as_deref(), Some("light"));
        assert!(!partial.exists());
    }

    #[test]
    fn failed_replacement_cleans_up_partial_and_preserves_error() {
        let dir = tempfile::tempdir().unwrap();
        let blocker = dir.path().join(UI_APPEARANCE_FILE);
        // A non-empty directory at the target path makes rename fail on every OS.
        fs::create_dir(&blocker).unwrap();
        fs::write(blocker.join("keep"), b"x").unwrap();
        let result = write_atomic(&blocker, "dark");
        assert!(matches!(result, Err(StoreError::UiPreferenceStorage)));
        assert!(!blocker.with_extension("txt.partial").exists());
        assert!(blocker.join("keep").exists());
    }
}
