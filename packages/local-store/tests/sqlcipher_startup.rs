use sornio_local_store::Store;
use std::sync::{Arc, Barrier};

const KEY: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const WORKER_ENV: &str = "SORNIO_SQLCIPHER_STARTUP_WORKER";

#[test]
fn parallel_encrypted_opens_start_in_fresh_processes() {
    for _ in 0..4 {
        let result = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "parallel_encrypted_opens_worker", "--nocapture"])
            .env(WORKER_ENV, "1")
            .output()
            .expect("start isolated SQLCipher worker");
        assert!(
            result.status.success(),
            "fresh-process concurrent opens failed: {}",
            String::from_utf8_lossy(&result.stderr)
        );
    }
}

#[test]
fn parallel_encrypted_opens_worker() {
    if std::env::var_os(WORKER_ENV).is_none() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let gate = Arc::new(Barrier::new(8));
    let workers: Vec<_> = (0..8)
        .map(|i| {
            let path = dir.path().join(format!("store-{i}.db"));
            let gate = gate.clone();
            std::thread::spawn(move || {
                gate.wait();
                let store = Store::open(&path, KEY).expect("concurrent encrypted store open");
                drop(store);
                let bytes = std::fs::read(path).unwrap();
                assert!(
                    !bytes.starts_with(b"SQLite format 3\0"),
                    "workspace must be encrypted"
                );
            })
        })
        .collect();
    for worker in workers {
        worker.join().unwrap();
    }
}
