//! Native read-only recovery facts. No credentials, payload bytes or customer
//! names leave this capture. The result is not a global event order or grant.
use super::{event_type, occurred_at_iso, payload_sha256, STREAMS};
use crate::{billing::valid_id, Store, StoreError};
use serde::Serialize;
use sha2::{Digest, Sha256};

const MAX_ROWS: usize = 10_000;
const MAX_PAYLOAD: usize = 1_048_576;
const MAX_BYTES: usize = 32 * MAX_PAYLOAD;

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NativeRestoreEvidence {
    pub version: u8,
    pub business_id: String,
    pub restore_generation: String,
    pub order_authority: &'static str,
    pub heads: [String; 4],
    pub event_count: usize,
    pub outbox_digest: String,
    pub fact_count: usize,
    pub facts_digest: String,
    /// Full local row identity, including domains that have no cloud projector.
    /// Never serialize it as portable evidence of replay or owner approval.
    #[serde(skip_serializing)]
    pub local_state_digest: String,
}

fn frame(hash: &mut Sha256, fields: &[&str]) -> Result<(), StoreError> {
    hash.update(serde_json::to_vec(fields)?);
    hash.update(b"\n");
    Ok(())
}

// Independent streams, deliberately in STREAMS order, not an asserted
// inter-stream history. Oversized payloads become NULL before being loaded.
const OUTBOX: [&str; 4] = [
    "SELECT sequence,invoice_id,CASE WHEN length(CAST(payload AS BLOB))<=1048576 THEN payload END FROM local_billing_outbox ORDER BY sequence LIMIT 10001",
    "SELECT sequence,operation_id,CASE WHEN length(CAST(payload AS BLOB))<=1048576 THEN payload END FROM local_customer_outbox ORDER BY sequence LIMIT 10001",
    "SELECT sequence,operation_id,CASE WHEN length(CAST(payload AS BLOB))<=1048576 THEN payload END FROM local_retail_outbox ORDER BY sequence LIMIT 10001",
    "SELECT sequence,operation_id,CASE WHEN length(CAST(payload AS BLOB))<=1048576 THEN payload END FROM local_inventory_outbox ORDER BY sequence LIMIT 10001",
];

/// Called only inside the workspace's owner-verified read transaction.
pub(crate) fn capture(store: &Store) -> Result<NativeRestoreEvidence, StoreError> {
    if store.0.is_autocommit() {
        return Err(StoreError::AccessUnavailable);
    }
    let business_id = crate::identity::scope(&store.0)?.business_id;
    let (recovery_business, restore_generation): (String, String) = store.0.query_row(
        "SELECT business_id,generation FROM local_recovery_identity WHERE singleton=1",
        [],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    if recovery_business != business_id
        || !valid_id(&business_id)
        || business_id.len() < 8
        || !valid_id(&restore_generation)
    {
        return Err(StoreError::WorkspaceMismatch);
    }
    let mut outbox = Sha256::new();
    frame(
        &mut outbox,
        &["sornio-native-outbox-v1", &business_id, &restore_generation],
    )?;
    let mut heads = core::array::from_fn(|_| "0".to_string());
    let mut event_count = 0usize;
    let mut bytes = 0usize;
    for (index, sql) in OUTBOX.iter().enumerate() {
        let mut stmt = store.0.prepare(sql)?;
        let mut rows = stmt.query([])?;
        let mut head = 0i64;
        while let Some(row) = rows.next()? {
            event_count += 1;
            if event_count > MAX_ROWS {
                return Err(StoreError::RecoveryChanged);
            }
            let sequence: i64 = row.get(0)?;
            let operation: String = row.get(1)?;
            let payload: String = row
                .get::<_, Option<String>>(2)?
                .ok_or(StoreError::RecoveryChanged)?;
            bytes = bytes
                .checked_add(payload.len())
                .ok_or(StoreError::RecoveryChanged)?;
            if sequence != head + 1 || !valid_id(&operation) || bytes > MAX_BYTES {
                return Err(StoreError::RecoveryChanged);
            }
            let parsed: serde_json::Value = serde_json::from_str(&payload)?;
            let kind = event_type(&parsed);
            let occurred = occurred_at_iso(&parsed)?;
            frame(
                &mut outbox,
                &[
                    STREAMS[index],
                    &sequence.to_string(),
                    &operation,
                    &kind,
                    &occurred,
                    &payload_sha256(&payload),
                ],
            )?;
            head = sequence;
        }
        heads[index] = head.to_string();
    }
    let mut facts = Sha256::new();
    frame(&mut facts, &["sornio-native-facts-v1", &business_id])?;
    let mut stmt = store.0.prepare(include_str!("native-restore-facts.sql"))?;
    let mut rows = stmt.query([])?;
    let mut fact_count = 0usize;
    while let Some(row) = rows.next()? {
        fact_count += 1;
        if fact_count > MAX_ROWS {
            return Err(StoreError::RecoveryChanged);
        }
        let raw: String = row
            .get::<_, Option<String>>(0)?
            .ok_or(StoreError::RecoveryChanged)?;
        let values: Vec<String> = serde_json::from_str(&raw)?;
        let valid_shape = match values.first().map(String::as_str) {
            Some("invoice") => values.len() == 8 && (values[7].is_empty() || valid_id(&values[7])),
            Some("stock" | "customer") => values.len() == 3,
            _ => false,
        };
        if !valid_shape || !values.get(1).is_some_and(|id| valid_id(id)) {
            return Err(StoreError::RecoveryChanged);
        }
        let fields: Vec<&str> = values.iter().map(String::as_str).collect();
        frame(&mut facts, &fields)?;
    }
    Ok(NativeRestoreEvidence {
        version: 1,
        business_id,
        restore_generation,
        order_authority: "per-stream-only",
        heads,
        event_count,
        outbox_digest: format!("{:x}", outbox.finalize()),
        fact_count,
        facts_digest: format!("{:x}", facts.finalize()),
        local_state_digest: crate::recovery::restore_source_digest(&store.0)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_sqlite_and_typescript_fact_digest_vector() {
        let vector: serde_json::Value =
            serde_json::from_str(include_str!("../fixtures/native-restore-facts-v1.json")).unwrap();
        let business = vector["businessId"].as_str().unwrap();
        let mut hash = Sha256::new();
        frame(&mut hash, &["sornio-native-facts-v1", business]).unwrap();
        for row in vector["facts"].as_array().unwrap() {
            let fields: Vec<&str> = row
                .as_array()
                .unwrap()
                .iter()
                .map(|field| field.as_str().unwrap())
                .collect();
            frame(&mut hash, &fields).unwrap();
        }
        assert_eq!(
            format!("{:x}", hash.finalize()),
            vector["factsDigest"].as_str().unwrap()
        );
    }
}
