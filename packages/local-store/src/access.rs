//! Native sessions; each command revalidates scope, revision, role and expiry.
use crate::identity::{
    self, AuditEntry, LocalSession, OwnerSetup, Permission, Principal, Scope, StaffChange,
    StaffDetails,
};
use crate::{
    catalog::{AddProduct, AdjustStock, Product},
    Draft, SavedCopy, Snapshot, Store, StoreError,
};
use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Algorithm, Argon2, Params, Version,
};
use rusqlite::{params, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use std::{
    cell::Cell,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
const HASH_PREFIX: &str = "$argon2id$v=19$m=19456,t=2,p=1$";
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct AccessStatus {
    pub configured: bool,
    pub unlocked: bool,
}
pub struct Workspace {
    store: Store,
    last_activity: Cell<Instant>,
}
impl Workspace {
    #[cfg(test)]
    pub(crate) fn store_for_test(&self) -> &Store {
        &self.store
    }
    /// Test-only aliases so the Phase 21B purchasing protocol suite can drive the
    /// same public surfaces the desktop IPC and the hub router do, without
    /// widening production visibility for any of them.
    #[cfg(test)]
    pub(crate) fn hub_configure_for_test(
        &mut self,
        enabled: bool,
        tls: Option<(String, String)>,
    ) -> Result<(), StoreError> {
        self.hub_configure(enabled, tls)
    }
    #[cfg(test)]
    pub(crate) fn hub_admin_for_test(&self) -> Result<serde_json::Value, StoreError> {
        self.hub_admin()
    }
    #[cfg(test)]
    pub(crate) fn hub_device_for_test(
        &mut self,
        id: &str,
        revision: i64,
        actor: Option<&str>,
    ) -> Result<(), StoreError> {
        self.hub_device(id, revision, actor)
    }
    #[cfg(test)]
    pub(crate) fn local_session_for_test(&self) -> Option<crate::identity::LocalSession> {
        self.local_session().ok()
    }
    /// Reads the desktop idle clock without making the field itself reachable.
    #[cfg(test)]
    pub(crate) fn idle_clock_for_test(&self) -> std::time::Instant {
        self.last_activity.get()
    }
    /// Native enrollment only; no renderer or listener command is registered yet.
    pub fn enroll_lan_device(
        &mut self,
        request: crate::lan_authority::Enrollment,
        owner_password: &str,
    ) -> Result<crate::lan_authority::Device, StoreError> {
        let owner = self.require(Permission::Staff)?;
        self.login(&owner.username, owner_password)?;
        crate::lan_authority::enroll(&mut self.store, request)
    }
    pub fn change_lan_device(
        &mut self,
        id: &str,
        revision: i64,
        enabled: bool,
        capability: crate::lan_authority::Capability,
        owner_password: &str,
    ) -> Result<(), StoreError> {
        let owner = self.require(Permission::Staff)?;
        self.login(&owner.username, owner_password)?;
        crate::lan_authority::change(&mut self.store, id, revision, enabled, capability)
    }
    pub fn list_lan_devices(&self) -> Result<Vec<crate::lan_authority::Device>, StoreError> {
        self.read(Permission::Staff, |s| crate::lan_authority::list(&s.0))
    }
    /// The future TLS adapter must own a separate Workspace for authentication.
    /// The verified peer and session cannot be deserialized from an IPC request.
    pub fn authenticate_lan_peer(
        &mut self,
        peer: &crate::lan_authority::VerifiedPeer,
        scope: &Scope,
        generation: &str,
        username: &str,
        password: &str,
    ) -> Result<crate::lan_authority::Session, StoreError> {
        self.lock();
        crate::lan_authority::preauthenticate(&self.store.0, peer, scope, generation)?;
        self.login(username, password)?;
        crate::lan_authority::bind(&mut self.store, peer, scope, generation)
    }
    pub fn lan_products(
        &self,
        peer: &crate::lan_authority::VerifiedPeer,
        session: &crate::lan_authority::Session,
        scope: &Scope,
        generation: &str,
    ) -> Result<Vec<Product>, StoreError> {
        crate::lan_authority::products(&self.store, peer, session, scope, generation)
    }
    pub fn post_lan_cash_invoice(
        &mut self,
        peer: &crate::lan_authority::VerifiedPeer,
        session: &crate::lan_authority::Session,
        scope: &Scope,
        generation: &str,
        request: crate::billing::PostInvoice,
    ) -> Result<crate::lan_authority::Receipt, StoreError> {
        crate::lan_authority::post(&mut self.store, peer, session, scope, generation, request)
    }
    pub(crate) fn into_recovery_store(self) -> Store {
        self.store
    }
    pub(crate) fn store_owner_username(&self) -> Result<String, StoreError> {
        Ok(self.store.0.query_row(
            "SELECT username FROM local_principals WHERE role='owner' AND enabled=1",
            [],
            |r| r.get(0),
        )?)
    }

    fn recovery_authorize(&mut self, password: &str) -> Result<(), StoreError> {
        if self.status()?.configured {
            self.require(Permission::Settings)?;
        }
        if self.status()?.configured {
            let username: String = self.store.0.query_row(
                "SELECT username FROM local_principals WHERE role='owner' AND enabled=1",
                [],
                |r| r.get(0),
            )?;
            self.login(&username, password)?;
            self.require(Permission::Settings)?;
        }
        Ok(())
    }

    pub fn last_restore(&self) -> Result<Option<crate::recovery::RestoreReceipt>, StoreError> {
        self.read(Permission::Settings, |s| Ok(s.0.query_row(
            "SELECT backup_id,created_at FROM local_recovery_audit WHERE action='restore_committed' ORDER BY seq DESC LIMIT 1", [],
            |r| Ok(crate::recovery::RestoreReceipt { backup_id:r.get(0)?,created_at:r.get(1)? }),
        ).optional()?))
    }

    /// Paths come from the native file picker, never renderer-provided paths.
    pub fn export_backup(
        &mut self,
        destination: &std::path::Path,
        current_password: &str,
        recovery_password: &str,
    ) -> Result<crate::recovery::BackupPreview, StoreError> {
        self.require(Permission::Settings)?;
        self.recovery_authorize(current_password)?;
        if current_password == recovery_password {
            return Err(StoreError::InvalidRecoveryPassword);
        }
        let preview = crate::recovery::export(&mut self.store, destination, recovery_password)?;
        self.store.record_backup_exported(
            &preview.file_path,
            &preview.backup_id,
            &preview.file_sha256,
        )?;
        Ok(preview)
    }

    pub fn preview_backup(
        &mut self,
        source: &std::path::Path,
        current_password: &str,
        recovery_password: &str,
        original_password: &str,
    ) -> Result<crate::recovery::BackupPreview, StoreError> {
        self.recovery_authorize(current_password)?;
        let result = crate::recovery::preview(
            &mut self.store,
            source,
            recovery_password,
            original_password,
        );
        if matches!(
            &result,
            Err(StoreError::IncorrectPassword | StoreError::RateLimited)
        ) {
            self.lock();
        }
        result
    }

    pub fn restore_backup(
        &mut self,
        source: &std::path::Path,
        safety_directory: &std::path::Path,
        current_password: &str,
        recovery_password: &str,
        original_password: &str,
        preview: &crate::recovery::BackupPreview,
        confirmation: &str,
    ) -> Result<String, StoreError> {
        self.recovery_authorize(current_password)?;
        let result = crate::recovery::restore(
            &mut self.store,
            source,
            safety_directory,
            recovery_password,
            original_password,
            preview,
            confirmation,
        );
        self.lock();
        result
    }

    pub fn new(mut store: Store) -> Self {
        store.1 = None;
        Self {
            store,
            last_activity: Cell::new(Instant::now()),
        }
    }
    pub fn status(&self) -> Result<AccessStatus, StoreError> {
        identity::scope(&self.store.0)?;
        let configured: bool = self.store.0.query_row(
            "SELECT EXISTS(SELECT 1 FROM local_principals WHERE role='owner')",
            [],
            |r| r.get(0),
        )?;
        Ok(AccessStatus {
            configured,
            unlocked: self.authorize(Permission::View).is_ok(),
        })
    }
    pub fn local_session(&self) -> Result<LocalSession, StoreError> {
        let principal = self.authorize(Permission::View)?;
        Ok(LocalSession {
            scope: identity::scope(&self.store.0)?,
            principal,
            business_name: self.store.0.query_row(
                "SELECT business_name FROM local_identity WHERE singleton=1",
                [],
                |r| r.get(0),
            )?,
        })
    }
    /// Boundary shared by IPC and future transport adapters. A supplied scope
    /// never selects a database and never grants authority.
    pub fn run_scoped<T>(
        &mut self,
        scope: &Scope,
        operation: impl FnOnce(&mut Self) -> Result<T, StoreError>,
    ) -> Result<T, StoreError> {
        let result = self.verify_scope(scope).and_then(|()| operation(self));
        if matches!(
            &result,
            Err(StoreError::Forbidden | StoreError::WorkspaceMismatch)
        ) {
            if let Ok(tx) = self
                .store
                .0
                .transaction_with_behavior(TransactionBehavior::Immediate)
            {
                if let Ok(actual) = identity::scope(&tx) {
                    let actor = self
                        .store
                        .1
                        .as_ref()
                        .and_then(|s| identity::verify(&tx, s, Permission::View).ok());
                    if identity::audit(&tx, &actual, actor.as_ref(), "authorization.denied", None)
                        .is_ok()
                    {
                        let _ = tx.commit();
                    }
                }
            }
        }
        result
    }
    pub fn verify_scope(&self, scope: &Scope) -> Result<(), StoreError> {
        self.require(Permission::View)?;
        if &identity::scope(&self.store.0)? != scope {
            return Err(StoreError::WorkspaceMismatch);
        }
        Ok(())
    }
    pub fn require(&self, permission: Permission) -> Result<Principal, StoreError> {
        let p = self.authorize(permission)?;
        self.last_activity.set(Instant::now());
        Ok(p)
    }
    // Passive access-status/session polling must not extend the idle deadline.
    fn authorize(&self, permission: Permission) -> Result<Principal, StoreError> {
        let session = self.store.1.as_ref().ok_or(StoreError::Locked)?;
        if self.last_activity.get().elapsed() >= Duration::from_secs(15 * 60) {
            return Err(StoreError::Locked);
        }
        identity::verify(&self.store.0, session, permission)
    }
    pub fn provision_owner(
        &mut self,
        setup: OwnerSetup,
        password: &str,
    ) -> Result<AccessStatus, StoreError> {
        self.store.1 = None;
        let username = identity::username(&setup.username)?;
        if !identity::text(&setup.business_name, 120)
            || !identity::text(&setup.display_name, 80)
            || ![
                "gym",
                "cafe",
                "kirana",
                "salon",
                "electronics",
                "boutique",
                "service",
                "general",
            ]
            .contains(&setup.business_type.as_str())
        {
            return Err(StoreError::InvalidIdentity);
        }
        let hash = hash_password(password)?;
        let tx = self
            .store
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let configured: bool =
            tx.query_row("SELECT EXISTS(SELECT 1 FROM local_principals)", [], |r| {
                r.get(0)
            })?;
        if configured {
            return Err(StoreError::AccessConfigured);
        }
        let scope = identity::scope(&tx)?;
        let id = identity::random_id()?;
        if tx.execute("INSERT INTO local_principals(id,business_id,username,display_name,role,enabled,revision,password_hash) VALUES(?1,?2,?3,?4,'owner',1,1,?5)",params![id,scope.business_id,username,setup.display_name,hash])?!=1 { return Err(StoreError::AccessUnavailable); }
        if tx.execute(
            "UPDATE local_identity SET business_name=?1,business_type=?2 WHERE singleton=1",
            params![setup.business_name, setup.business_type],
        )? != 1
        {
            return Err(StoreError::AccessUnavailable);
        }
        let initial_category = match setup.business_type.as_str() {
            "kirana" => "kirana_grocery",
            "electronics" => "electronics_mobile",
            "boutique" => "apparel_footwear",
            _ => "general",
        };
        let _ = tx.execute(
            "UPDATE local_shop_profile SET retail_category = ?1 WHERE singleton = 1",
            [initial_category],
        )?;
        let p = identity::principal(&tx, &id)?;
        identity::audit(&tx, &scope, Some(&p), "owner.provisioned", Some(&id))?;
        let session = identity::session(&tx, scope, &p)?;
        tx.commit()?;
        #[cfg(test)]
        credential_tests::after_auth_commit();
        self.store.1 = Some(session);
        self.last_activity.set(Instant::now());
        self.status()
    }
    pub fn login(&mut self, username: &str, password: &str) -> Result<AccessStatus, StoreError> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| StoreError::AccessUnavailable)?
            .as_secs();
        self.login_at(
            username,
            password,
            i64::try_from(now).map_err(|_| StoreError::AccessUnavailable)?,
        )
    }
    fn login_at(
        &mut self,
        username: &str,
        password: &str,
        now: i64,
    ) -> Result<AccessStatus, StoreError> {
        self.store.1 = None;
        if now < 0 || password.len() > 512 {
            return Err(StoreError::InvalidPassword);
        }
        let username = identity::username(username)?;
        let tx = self
            .store
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let scope = identity::scope(&tx)?;
        // Database-wide persistent budget prevents cycling through usernames.
        let (global_attempts, global_retry): (i64, i64) = tx.query_row(
            "SELECT failed_attempts,retry_after FROM workspace_access WHERE singleton=1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        if now < global_retry {
            return Err(StoreError::RateLimited);
        }
        let row:Option<(String,String,i64,i64)>=tx.query_row("SELECT id,password_hash,failed_attempts,retry_after FROM local_principals WHERE username=?1",[&username],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).optional()?;
        let mut accepted = None;
        if let Some((id, hash, _, retry)) = &row {
            if now < *retry {
                return Err(StoreError::RateLimited);
            }
            if verify_password(password, hash)? {
                let p = identity::principal(&tx, id)?;
                if p.enabled {
                    accepted = Some(p);
                }
            }
        } else {
            // Same bounded Argon2 work; unknown users do not get a fast oracle.
            let _ = hash_password("Unknown account verification only")?;
        }
        if let Some(p) = accepted {
            if tx.execute(
                "UPDATE local_principals SET failed_attempts=0,retry_after=0 WHERE id=?1",
                [&p.id],
            )? != 1
            {
                return Err(StoreError::AccessUnavailable);
            }
            if tx.execute(
                "UPDATE workspace_access SET failed_attempts=0,retry_after=0 WHERE singleton=1",
                [],
            )? != 1
            {
                return Err(StoreError::AccessUnavailable);
            }
            identity::audit(&tx, &scope, Some(&p), "session.unlocked", None)?;
            let session = identity::session(&tx, scope, &p)?;
            tx.commit()?;
            #[cfg(test)]
            credential_tests::after_auth_commit();
            self.store.1 = Some(session);
            self.last_activity.set(Instant::now());
            self.status()
        } else {
            let attempts = (if global_retry > 0 { 0 } else { global_attempts } + 1).min(5);
            let retry = if attempts == 5 {
                now.saturating_add(60)
            } else {
                0
            };
            if tx.execute(
                "UPDATE workspace_access SET failed_attempts=?1,retry_after=?2 WHERE singleton=1",
                params![attempts, retry],
            )? != 1
            {
                return Err(StoreError::AccessUnavailable);
            }
            if let Some((id, _, attempts, old_retry)) = row {
                let failed = (if old_retry > 0 { 0 } else { attempts } + 1).min(5);
                if tx.execute(
                    "UPDATE local_principals SET failed_attempts=?1,retry_after=?2 WHERE id=?3",
                    params![
                        failed,
                        if failed == 5 {
                            now.saturating_add(60)
                        } else {
                            0
                        },
                        id
                    ],
                )? != 1
                {
                    return Err(StoreError::AccessUnavailable);
                }
            }
            identity::audit(&tx, &scope, None, "session.denied", None)?;
            tx.commit()?;
            Err(if retry > 0 {
                StoreError::RateLimited
            } else {
                StoreError::IncorrectPassword
            })
        }
    }
    pub fn lock(&mut self) {
        // Lock memory even if an audit write fails; a disk fault cannot keep access open.
        if let Some(session) = self.store.1.take() {
            if let Ok(tx) = self
                .store
                .0
                .transaction_with_behavior(TransactionBehavior::Immediate)
            {
                let p = identity::verify(&tx, &session, Permission::View).ok();
                if identity::audit(&tx, &session.scope, p.as_ref(), "session.locked", None).is_ok()
                {
                    let _ = tx.commit();
                }
            }
        }
    }
    pub fn create_staff(
        &mut self,
        details: StaffDetails,
        password: &str,
    ) -> Result<Principal, StoreError> {
        self.require(Permission::Staff)?;
        let username = identity::username(&details.username)?;
        if details.role == identity::Role::Owner || !identity::text(&details.display_name, 80) {
            return Err(StoreError::InvalidIdentity);
        }
        let hash = hash_password(password)?;
        let id = identity::random_id()?;
        let tx = self
            .store
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        identity::guard(
            &tx,
            &self.store.1,
            Permission::Staff,
            "staff.create_authorized",
            Some(&id),
        )?;
        if tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM local_principals WHERE username=?1)",
            [&username],
            |r| r.get::<_, bool>(0),
        )? {
            return Err(StoreError::AccountExists);
        }
        let scope = identity::scope(&tx)?;
        let count: i64 = tx.query_row("SELECT COUNT(*) FROM local_principals", [], |r| r.get(0))?;
        if count >= 100 {
            return Err(StoreError::InvalidIdentity);
        }
        if tx.execute("INSERT INTO local_principals(id,business_id,username,display_name,role,enabled,revision,password_hash) VALUES(?1,?2,?3,?4,?5,1,1,?6)",params![id,scope.business_id,username,details.display_name,details.role.key(),hash])?!=1 { return Err(StoreError::AccessUnavailable); }
        let p = identity::principal(&tx, &id)?;
        identity::audit_details(
            &tx,
            self.store.1.as_ref().ok_or(StoreError::Locked)?,
            "staff.created",
            &id,
            serde_json::json!({"account":p}),
        )?;
        tx.commit()?;
        Ok(p)
    }
    /// Requires the current credential; all sessions for this principal are revoked.
    pub fn change_password(
        &mut self,
        current_password: &str,
        new_password: &str,
    ) -> Result<(), StoreError> {
        let actor = self.require(Permission::View)?;
        self.login(&actor.username, current_password)?;
        let hash = hash_password(new_password)?;
        let tx = self
            .store
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let session = self.store.1.as_ref().ok_or(StoreError::Locked)?;
        let actor = identity::verify(&tx, session, Permission::View)?;
        let revision = actor
            .revision
            .checked_add(1)
            .ok_or(StoreError::AccessUnavailable)?;
        if tx.execute("UPDATE local_principals SET password_hash=?1,revision=?2,failed_attempts=0,retry_after=0 WHERE id=?3 AND revision=?4",params![hash,revision,actor.id,actor.revision])? != 1 { return Err(StoreError::Conflict); }
        if actor.role == identity::Role::Owner
            && tx.execute(
                "UPDATE workspace_access SET password_hash=NULL WHERE singleton=1",
                [],
            )? != 1
        {
            return Err(StoreError::AccessUnavailable);
        }
        identity::audit(
            &tx,
            &session.scope,
            Some(&actor),
            "credentials.password_changed",
            Some(&actor.id),
        )?;
        tx.commit()?;
        self.store.1 = None;
        Ok(())
    }
    /// An enabled Owner must freshly authenticate. Never resets an Owner or enables staff.
    pub fn reset_staff_password(
        &mut self,
        id: &str,
        expected_revision: i64,
        owner_password: &str,
        new_password: &str,
    ) -> Result<Principal, StoreError> {
        let actor = self.require(Permission::Staff)?;
        if !crate::billing::valid_id(id) || expected_revision < 1 {
            return Err(StoreError::InvalidIdentity);
        }
        self.login(&actor.username, owner_password)?;
        let hash = hash_password(new_password)?;
        let tx = self
            .store
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let session = self.store.1.as_ref().ok_or(StoreError::Locked)?;
        let actor = identity::verify(&tx, session, Permission::Staff)?;
        let target = identity::principal(&tx, id)?;
        if target.role == identity::Role::Owner {
            return Err(StoreError::Forbidden);
        }
        let revision = target
            .revision
            .checked_add(1)
            .ok_or(StoreError::AccessUnavailable)?;
        if tx.execute("UPDATE local_principals SET password_hash=?1,revision=?2,failed_attempts=0,retry_after=0 WHERE id=?3 AND revision=?4",params![hash,revision,id,expected_revision])? != 1 { return Err(StoreError::Conflict); }
        identity::audit(
            &tx,
            &session.scope,
            Some(&actor),
            "credentials.staff_password_reset",
            Some(id),
        )?;
        let updated = identity::principal(&tx, id)?;
        tx.commit()?;
        Ok(updated)
    }
    pub fn change_staff(&mut self, change: StaffChange) -> Result<Principal, StoreError> {
        self.require(Permission::Staff)?;
        if change.role == identity::Role::Owner || !crate::billing::valid_id(&change.id) {
            return Err(StoreError::InvalidIdentity);
        }
        let tx = self
            .store
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        identity::guard(
            &tx,
            &self.store.1,
            Permission::Staff,
            "staff.change_authorized",
            Some(&change.id),
        )?;
        let p = identity::principal(&tx, &change.id)?;
        if p.role == identity::Role::Owner {
            return Err(StoreError::Forbidden);
        }
        if tx.execute("UPDATE local_principals SET role=?1,enabled=?2,revision=revision+1 WHERE id=?3 AND revision=?4",params![change.role.key(),change.enabled,change.id,change.expected_revision])?!=1 { return Err(StoreError::Conflict); }
        let result = identity::principal(&tx, &change.id)?;
        identity::audit_details(
            &tx,
            self.store.1.as_ref().ok_or(StoreError::Locked)?,
            "staff.changed",
            &change.id,
            serde_json::json!({"before":p,"after":result}),
        )?;
        tx.commit()?;
        Ok(result)
    }
    pub fn list_staff(&self) -> Result<Vec<Principal>, StoreError> {
        self.require(Permission::Staff)?;
        let tx = self.store.0.unchecked_transaction()?;
        identity::verify(
            &tx,
            self.store.1.as_ref().ok_or(StoreError::Locked)?,
            Permission::Staff,
        )?;
        let ids: Vec<String> = {
            let mut q =
                tx.prepare("SELECT id FROM local_principals ORDER BY username LIMIT 100")?;
            let rows = q.query_map([], |r| r.get(0))?;
            rows.collect::<Result<_, _>>()?
        };
        let result = ids
            .iter()
            .map(|id| identity::principal(&tx, id))
            .collect::<Result<_, _>>()?;
        tx.commit()?;
        Ok(result)
    }
    pub fn identity_audit(&self, after: i64) -> Result<Vec<AuditEntry>, StoreError> {
        self.require(Permission::Audit)?;
        if after < 0 {
            return Err(StoreError::InvalidIdentity);
        }
        let tx = self.store.0.unchecked_transaction()?;
        identity::verify(
            &tx,
            self.store.1.as_ref().ok_or(StoreError::Locked)?,
            Permission::Audit,
        )?;
        let result = {
            let mut q=tx.prepare("SELECT sequence,actor_id,actor_role,action,target,created_at,details FROM local_identity_audit WHERE sequence>?1 ORDER BY sequence LIMIT 100")?;
            let rows = q.query_map([after], |r| {
                Ok(AuditEntry {
                    sequence: r.get(0)?,
                    actor_id: r.get(1)?,
                    actor_role: r.get(2)?,
                    action: r.get(3)?,
                    target: r.get(4)?,
                    created_at: r.get(5)?,
                    details: r.get(6)?,
                })
            })?;
            rows.collect::<Result<_, _>>()?
        };
        tx.commit()?;
        Ok(result)
    }
    // Only storage-unit tests retain the old shorthand. It is not compiled into Tauri.
    #[cfg(test)]
    pub fn setup(&mut self, password: &str) -> Result<AccessStatus, StoreError> {
        self.provision_owner(
            OwnerSetup {
                business_name: "Test business".into(),
                business_type: "general".into(),
                display_name: "Owner".into(),
                username: "owner".into(),
            },
            password,
        )
    }
    #[cfg(test)]
    pub fn unlock(&mut self, password: &str) -> Result<AccessStatus, StoreError> {
        self.login("owner", password)
    }
    pub fn save_customer(
        &mut self,
        r: crate::customers::SaveCustomer,
    ) -> Result<crate::customers::Customer, StoreError> {
        self.require(Permission::ManageCustomers)?;
        self.store.save_customer(r)
    }
    pub fn read_customer(&self, id: &str) -> Result<crate::customers::Customer, StoreError> {
        self.require(Permission::CustomerRead)?;
        self.store.read_customer(id)
    }
    pub fn find_customers(
        &self,
        search: &str,
        overdue_only: bool,
    ) -> Result<Vec<crate::customers::Customer>, StoreError> {
        self.require(if overdue_only {
            Permission::Reports
        } else {
            Permission::CustomerRead
        })?;
        self.store.find_customers(search, overdue_only)
    }
    pub fn prepare_credit(&mut self, r: crate::customers::CreditRequest) -> Result<(), StoreError> {
        self.require(if r.kind == crate::customers::CreditKind::Repayment {
            Permission::CollectCredit
        } else {
            Permission::CorrectCredit
        })?;
        self.store.prepare_credit(r)
    }
    pub fn post_credit(
        &mut self,
        r: crate::customers::CreditRequest,
    ) -> Result<crate::customers::CreditReceipt, StoreError> {
        self.require(if r.kind == crate::customers::CreditKind::Repayment {
            Permission::CollectCredit
        } else {
            Permission::CorrectCredit
        })?;
        self.store.post_credit(r, true)
    }
    pub fn pending_credit(&self) -> Result<Option<crate::customers::PendingCredit>, StoreError> {
        self.require(Permission::CollectCredit)?;
        self.store.pending_credit()
    }
    pub fn clear_credit(&mut self, id: &str, saved: bool) -> Result<(), StoreError> {
        self.require(Permission::CollectCredit)?;
        self.store.clear_credit(id, saved)
    }
    pub fn link_credit(
        &mut self,
        r: crate::customers::LinkCredit,
    ) -> Result<crate::customers::CreditReceipt, StoreError> {
        self.require(Permission::CorrectCredit)?;
        self.store.link_credit(r)
    }
    pub fn customer_statement(
        &self,
        id: &str,
        after: i64,
        through: Option<i64>,
    ) -> Result<crate::customers::Statement, StoreError> {
        self.require(Permission::CustomerRead)?;
        self.store.customer_statement(id, after, through)
    }
    pub fn print_customer_statement(
        &self,
        id: &str,
        through: Option<i64>,
    ) -> Result<String, StoreError> {
        self.require(Permission::CustomerRead)?;
        self.store.print_customer_statement(id, through)
    }
    pub fn save_supplier(
        &mut self,
        r: crate::purchasing::SaveSupplier,
    ) -> Result<crate::purchasing::Supplier, StoreError> {
        self.require(Permission::ManageSuppliers)?;
        self.store.save_supplier(r)
    }
    pub fn find_suppliers(
        &self,
        search: &str,
        include_archived: bool,
    ) -> Result<Vec<crate::purchasing::Supplier>, StoreError> {
        self.require(Permission::SupplierRead)?;
        self.store.find_suppliers(search, include_archived)
    }
    pub fn supplier_duplicates(
        &self,
        name: &str,
        phone: Option<&str>,
        gstin: Option<&str>,
    ) -> Result<Vec<crate::purchasing::Supplier>, StoreError> {
        self.require(Permission::SupplierRead)?;
        self.store.supplier_duplicates(name, phone, gstin)
    }
    pub fn supplier_statement(
        &self,
        id: &str,
        after: i64,
        through: Option<i64>,
    ) -> Result<crate::purchasing::SupplierStatement, StoreError> {
        self.require(Permission::SupplierRead)?;
        self.store.supplier_statement(id, after, through)
    }
    pub fn list_purchase_returns(
        &self,
        supplier_id: &str,
    ) -> Result<Vec<crate::purchasing::PurchaseReturn>, StoreError> {
        self.require(Permission::SupplierRead)?;
        self.store.list_purchase_returns(supplier_id)
    }
    pub fn create_purchase_order(
        &mut self,
        r: crate::purchasing::CreatePurchaseOrder,
    ) -> Result<crate::purchasing::PurchaseOrder, StoreError> {
        self.require(Permission::ManagePurchaseOrders)?;
        self.store.create_purchase_order(r)
    }
    pub fn update_purchase_order(
        &mut self,
        r: crate::purchasing::UpdatePurchaseOrder,
    ) -> Result<crate::purchasing::PurchaseOrder, StoreError> {
        self.require(Permission::ManagePurchaseOrders)?;
        self.store.update_purchase_order(r)
    }
    pub fn get_purchase_order(
        &self,
        id: &str,
    ) -> Result<crate::purchasing::PurchaseOrder, StoreError> {
        self.require(Permission::SupplierRead)?;
        self.store.get_purchase_order(id)
    }
    pub fn find_purchase_orders(
        &self,
        search: &str,
        status: &str,
        supplier_id: &str,
    ) -> Result<Vec<crate::purchasing::PurchaseOrderSummary>, StoreError> {
        self.require(Permission::SupplierRead)?;
        self.store.find_purchase_orders(search, status, supplier_id)
    }
    pub fn submit_purchase_order(
        &mut self,
        r: crate::purchasing::TransitionPurchaseOrder,
    ) -> Result<crate::purchasing::PurchaseOrder, StoreError> {
        self.require(Permission::ManagePurchaseOrders)?;
        self.store.submit_purchase_order(r)
    }
    pub fn decide_purchase_order(
        &mut self,
        r: crate::purchasing::DecidePurchaseOrder,
    ) -> Result<crate::purchasing::PurchaseOrder, StoreError> {
        self.require(Permission::ApprovePurchaseOrder)?;
        self.store.decide_purchase_order(r)
    }
    pub fn cancel_purchase_order(
        &mut self,
        r: crate::purchasing::TransitionPurchaseOrder,
    ) -> Result<crate::purchasing::PurchaseOrder, StoreError> {
        let current = self.store.get_purchase_order(&r.id)?;
        self.require(if current.status == "approved" {
            Permission::ApprovePurchaseOrder
        } else {
            Permission::ManagePurchaseOrders
        })?;
        self.store.cancel_purchase_order(r)
    }
    pub fn close_purchase_order(
        &mut self,
        r: crate::purchasing::TransitionPurchaseOrder,
    ) -> Result<crate::purchasing::PurchaseOrder, StoreError> {
        self.require(Permission::ApprovePurchaseOrder)?;
        self.store.close_purchase_order(r)
    }
    pub fn post_goods_receipt(
        &mut self,
        r: crate::purchasing::PostGoodsReceipt,
    ) -> Result<crate::purchasing::GoodsReceipt, StoreError> {
        self.require(Permission::ReceiveStock)?;
        self.store.post_goods_receipt(r)
    }
    pub fn list_goods_receipts(
        &self,
        order_id: &str,
    ) -> Result<Vec<crate::purchasing::GoodsReceipt>, StoreError> {
        self.require(Permission::SupplierRead)?;
        self.store.list_goods_receipts(order_id)
    }
    pub fn post_supplier_invoice(
        &mut self,
        r: crate::purchasing::PostSupplierInvoice,
    ) -> Result<crate::purchasing::SupplierInvoice, StoreError> {
        self.require(Permission::PaySuppliers)?;
        self.store.post_supplier_invoice(r)
    }
    pub fn post_supplier_payment(
        &mut self,
        r: crate::purchasing::PostSupplierPayment,
    ) -> Result<crate::purchasing::SupplierPayment, StoreError> {
        self.require(Permission::PaySuppliers)?;
        self.store.post_supplier_payment(r)
    }
    pub fn post_supplier_opening(
        &mut self,
        r: crate::purchasing::PostSupplierOpening,
    ) -> Result<crate::purchasing::SupplierReceipt, StoreError> {
        self.require(Permission::CorrectPayables)?;
        self.store.post_supplier_opening(r)
    }
    pub fn reverse_supplier_entry(
        &mut self,
        r: crate::purchasing::ReverseSupplierEntry,
    ) -> Result<crate::purchasing::SupplierReceipt, StoreError> {
        self.require(Permission::CorrectPayables)?;
        self.store.reverse_supplier_entry(r)
    }
    pub fn post_purchase_return(
        &mut self,
        r: crate::purchasing::PostPurchaseReturn,
    ) -> Result<crate::purchasing::PurchaseReturn, StoreError> {
        self.require(Permission::Refund)?;
        self.store.post_purchase_return(r)
    }
    pub fn prepare_retail(&mut self, r: crate::payments::Request) -> Result<(), StoreError> {
        self.require(r.action.permission())?;
        self.store.prepare_retail(r)
    }
    /// Production checkout staging. The native quote must have been reviewed
    /// before this exact request is checkpointed; legacy native callers keep
    /// using `prepare_retail`.
    pub fn prepare_reviewed_retail(
        &mut self,
        r: crate::payments::Request,
    ) -> Result<(), StoreError> {
        self.require(r.action.permission())?;
        r.action.require_review_digest()?;
        self.store.prepare_retail(r)
    }
    pub fn post_retail(
        &mut self,
        r: crate::payments::Request,
    ) -> Result<crate::payments::Receipt, StoreError> {
        self.require(r.action.permission())?;
        self.store.post_retail(r)
    }
    pub fn clear_retail(&mut self, id: &str, saved: bool) -> Result<(), StoreError> {
        self.require(Permission::Sell)?;
        self.store.clear_retail(id, saved)
    }
    pub fn retail_view(
        &self,
        day: &str,
        username: &str,
        invoice_id: Option<&str>,
    ) -> Result<crate::payments::View, StoreError> {
        self.require(Permission::Sell)?;
        self.store.retail_view(day, username, invoice_id)
    }
    pub fn quote_retail_return(
        &self,
        id: &str,
        lines: &[crate::payments::ReturnLine],
    ) -> Result<crate::payments::ReturnQuote, StoreError> {
        self.require(Permission::Refund)?;
        self.store.quote_retail_return(id, lines)
    }
    pub fn export_retail(&mut self, day: &str) -> Result<crate::payments::Export, StoreError> {
        self.require(Permission::Reports)?;
        self.store.export_retail(day)
    }
    pub fn takeover_payment(&mut self, id: &str, why: &str) -> Result<String, StoreError> {
        self.require(Permission::Settings)?;
        self.store.takeover_payment(id, why)
    }
    pub fn kitchen_view(&self) -> Result<crate::kitchen::Document, StoreError> {
        self.require(Permission::Sell)?;
        self.store.kitchen_view()
    }
    pub fn kitchen_action(
        &mut self,
        a: crate::kitchen::Action,
    ) -> Result<crate::kitchen::Document, StoreError> {
        self.require(Permission::KitchenView)?;
        self.store.kitchen_action(a)
    }
    pub fn restaurant_workspace(&self) -> Result<crate::kitchen::Document, StoreError> {
        self.require(Permission::KitchenView)?;
        self.store.restaurant_workspace()
    }
    pub fn restaurant_status(
        &self,
        order: String,
    ) -> Result<Option<crate::restaurant_recovery::Status>, StoreError> {
        self.require(Permission::Sell)?;
        self.store.restaurant_status(&order)
    }
    pub fn edit_restaurant(
        &mut self,
        order: String,
        expected: i64,
    ) -> Result<crate::restaurant_recovery::Status, StoreError> {
        self.require(Permission::Sell)?;
        self.store.edit_restaurant(&order, expected)
    }
    pub fn amend_restaurant(
        &mut self,
        r: crate::restaurant_recovery::Amendment,
    ) -> Result<crate::restaurant_recovery::Status, StoreError> {
        self.require(Permission::Sell)?;
        self.store.amend_restaurant(r)
    }
    pub fn takeover_restaurant(
        &mut self,
        order: String,
        expected: i64,
        target: String,
    ) -> Result<crate::restaurant_recovery::Status, StoreError> {
        self.require(Permission::Settings)?;
        self.store.takeover_restaurant(&order, expected, &target)
    }
    pub fn restaurant_menu(&self) -> Result<Vec<crate::restaurant_checkout::Menu>, StoreError> {
        self.require(Permission::Sell)?;
        self.store.restaurant_menu()
    }
    pub fn save_restaurant_menu(
        &mut self,
        m: crate::restaurant_checkout::Menu,
    ) -> Result<(), StoreError> {
        self.require(Permission::Settings)?;
        self.store.save_restaurant_menu(m)
    }
    pub fn prepare_restaurant(
        &mut self,
        r: crate::restaurant_checkout::Prepare,
    ) -> Result<crate::payments::Request, StoreError> {
        self.require(Permission::Sell)?;
        self.store.prepare_restaurant(r)
    }
    pub fn post_restaurant(
        &mut self,
        order: String,
        attempt: String,
    ) -> Result<crate::payments::Receipt, StoreError> {
        self.require(Permission::Sell)?;
        self.store.post_restaurant(&order, &attempt)
    }
    pub fn restaurant_view(&self) -> Result<crate::restaurant::View, StoreError> {
        self.require(Permission::KitchenView)?;
        self.store.restaurant_view()
    }
    pub fn restaurant_action(&mut self, r: crate::restaurant::Request) -> Result<(), StoreError> {
        self.require(
            if matches!(&r.action, crate::restaurant::Action::SetTicketState { .. }) {
                Permission::KitchenPrepare
            } else {
                Permission::Sell
            },
        )?;
        self.store.restaurant_action(r)
    }
    pub fn list_held_bills(&self) -> Result<Vec<crate::held_bills::Bill>, StoreError> {
        self.require(Permission::Sell)?;
        self.store.list_held_bills()
    }
    pub fn mutate_held_bill(
        &mut self,
        r: crate::held_bills::Mutation,
    ) -> Result<crate::held_bills::Resumed, StoreError> {
        self.require(Permission::Sell)?;
        self.store.mutate_held_bill(r)
    }
    pub fn prepare_held_checkout(
        &mut self,
        r: crate::held_bills::Prepare,
    ) -> Result<(), StoreError> {
        self.require(Permission::Sell)?;
        self.store.prepare_held_checkout(r)
    }
    pub fn prepare_reviewed_held_checkout(
        &mut self,
        r: crate::held_bills::Prepare,
    ) -> Result<(), StoreError> {
        self.require(Permission::Sell)?;
        r.invoice.require_review_digest()?;
        self.store.prepare_held_checkout(r)
    }
    pub fn quote_invoice(
        &self,
        request: &crate::billing::PostInvoice,
    ) -> Result<crate::billing::InvoiceTotals, StoreError> {
        self.require(Permission::Sell)?;
        let tx = self.store.0.unchecked_transaction()?;
        identity::verify(
            &tx,
            self.store.1.as_ref().ok_or(StoreError::Locked)?,
            Permission::Sell,
        )?;
        let quote = crate::billing::quote_invoice(&tx, request)?;
        tx.commit()?;
        Ok(quote)
    }

    pub fn prepare_checkout(
        &mut self,
        request: crate::billing::PostInvoice,
    ) -> Result<(), StoreError> {
        self.require(Permission::Sell)?;
        self.store.prepare_checkout(request)
    }
    /// Production checkout staging. The renderer cannot reach this path
    /// without the native quote's review identity.
    pub fn prepare_reviewed_checkout(
        &mut self,
        request: crate::billing::PostInvoice,
    ) -> Result<(), StoreError> {
        self.require(Permission::Sell)?;
        request.require_review_digest()?;
        self.store.prepare_checkout(request)
    }
    pub fn clear_checkout(&mut self, operation_id: &str, saved: bool) -> Result<(), StoreError> {
        self.require(Permission::Sell)?;
        self.store.clear_checkout(operation_id, saved)
    }
    pub fn cashier_state(&self) -> Result<crate::checkout::CashierState, StoreError> {
        self.require(Permission::Sell)?;
        let mut state = self.store.cashier_state()?;
        if !self
            .require(Permission::View)?
            .role
            .allows(Permission::Reports)
        {
            state.balances.cash_paise = "0".into();
            state.balances.credit_paise = "0".into();
        }
        Ok(state)
    }
    pub fn post_prepared_invoice(
        &mut self,
        request: crate::billing::PostInvoice,
    ) -> Result<crate::billing::Invoice, StoreError> {
        self.require(Permission::Sell)?;
        self.store.post_prepared_invoice(request)
    }
    pub fn post_invoice(
        &mut self,
        request: crate::billing::PostInvoice,
    ) -> Result<crate::billing::Invoice, StoreError> {
        self.require(Permission::Sell)?;
        self.store.post_invoice(request)
    }
    pub fn read_invoice(&self, id: &str) -> Result<crate::billing::Invoice, StoreError> {
        self.read(Permission::Sell, |s| s.read_invoice(id))
    }
    pub fn list_invoices(
        &self,
        after: i64,
    ) -> Result<Vec<crate::billing::InvoiceRecord>, StoreError> {
        self.require(Permission::Reports)?;
        self.read(Permission::Reports, |s| s.list_invoices(after))
    }
    pub fn billing_outbox(
        &self,
        after: i64,
    ) -> Result<Vec<crate::billing::OutboxRecord>, StoreError> {
        self.require(Permission::Outbox)?;
        self.read(Permission::Outbox, |s| s.billing_outbox(after))
    }

    /// Owner-only unpublished outbox plan. Query only; never opens a socket.
    pub fn unpublished_replication(
        &self,
        ack: &crate::replication::SidecarAck,
    ) -> Result<Vec<crate::replication::ReplicationRow>, StoreError> {
        self.require(Permission::Outbox)?;
        self.read(Permission::Outbox, |s| s.unpublished_replication(ack))
    }

    /// Owner-only, consistent native evidence for restore candidate review.
    /// Does not expose payloads, change the generation or open a network socket.
    pub fn restore_source_evidence(
        &self,
    ) -> Result<crate::replication::NativeRestoreEvidence, StoreError> {
        self.read(
            Permission::Outbox,
            crate::replication::capture_restore_evidence,
        )
    }

    pub fn restore_generation(&self) -> Result<String, StoreError> {
        self.require(Permission::Outbox)?;
        self.store.restore_generation()
    }

    pub fn read_workstation_settings(
        &self,
    ) -> Result<crate::workstation_settings::WorkstationSettings, StoreError> {
        self.read(Permission::View, |s| s.read_workstation_settings())
    }

    pub fn save_workstation_settings(
        &mut self,
        request: crate::workstation_settings::SaveWorkstationSettings,
    ) -> Result<crate::workstation_settings::WorkstationSettings, StoreError> {
        self.require(Permission::Settings)?;
        self.store.save_workstation_settings(request)
    }

    pub fn read_shop_profile(&self) -> Result<crate::retail_operations::ShopProfile, StoreError> {
        self.read(Permission::View, |s| s.read_shop_profile())
    }

    pub fn save_shop_profile(
        &mut self,
        request: crate::retail_operations::SaveShopProfile,
    ) -> Result<crate::retail_operations::ShopProfile, StoreError> {
        self.require(Permission::Settings)?;
        self.store.save_shop_profile(request)
    }

    pub fn list_product_details(
        &self,
    ) -> Result<Vec<crate::retail_operations::ProductDetails>, StoreError> {
        self.read(Permission::View, |s| s.list_product_details())
    }

    pub fn save_product_details(
        &mut self,
        request: crate::retail_operations::SaveProductDetails,
    ) -> Result<crate::retail_operations::ProductDetails, StoreError> {
        self.require(Permission::AddItem)?;
        self.store.save_product_details(request)
    }

    pub fn import_products(
        &mut self,
        request: crate::retail_operations::ImportCatalogRequest,
    ) -> Result<crate::retail_operations::ImportCatalogReceipt, StoreError> {
        self.require(Permission::AddItem)?;
        if request.items.iter().any(|item| item.tax.is_some()) {
            self.require(Permission::Settings)?;
        }
        self.store.import_products(request)
    }

    pub fn read_backup_config(&self) -> Result<crate::retail_operations::BackupConfig, StoreError> {
        self.read(Permission::Settings, |s| s.read_backup_config())
    }

    pub fn save_backup_config(
        &mut self,
        request: crate::retail_operations::SaveBackupConfig,
    ) -> Result<crate::retail_operations::BackupConfig, StoreError> {
        self.require(Permission::Settings)?;
        self.store.save_backup_config(request)
    }

    // R08 financial management. Every read is derived from the native journals
    // at read time; every write is an append-only posting that names its own
    // permission here so the IPC boundary cannot widen it.
    pub fn finance_overview(
        &self,
        from: &str,
        to: &str,
    ) -> Result<crate::finance_reports::Overview, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_overview(from, to)
    }
    pub fn finance_profit(
        &self,
        from: &str,
        to: &str,
    ) -> Result<crate::finance_reports::ProfitReport, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_profit(from, to)
    }
    pub fn finance_series(
        &self,
        from: &str,
        to: &str,
        grain: &str,
    ) -> Result<Vec<crate::finance_reports::PeriodSummary>, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_series(from, to, grain)
    }
    pub fn finance_expense_breakdown(
        &self,
        from: &str,
        to: &str,
    ) -> Result<crate::finance_reports::ExpenseBreakdown, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_expense_breakdown(from, to)
    }
    pub fn finance_cashbook(
        &self,
        from: &str,
        to: &str,
    ) -> Result<crate::finance_reports::Cashbook, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_cashbook(from, to)
    }
    pub fn finance_inventory_valuation(
        &self,
        through: &str,
    ) -> Result<crate::finance_reports::InventoryValuation, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_inventory_valuation(through)
    }
    pub fn finance_inventory_history(
        &self,
        product_id: &str,
        from: &str,
        to: &str,
    ) -> Result<Vec<crate::finance_reports::CostEvent>, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_inventory_history(product_id, from, to)
    }
    pub fn finance_supplier_payables(
        &self,
        through: &str,
    ) -> Result<Vec<crate::finance_reports::PartyBalance>, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_supplier_payables(through)
    }
    pub fn finance_customer_credit(
        &self,
        through: &str,
    ) -> Result<Vec<crate::finance_reports::PartyBalance>, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_customer_credit(through)
    }
    pub fn finance_reconciliation(
        &self,
        from: &str,
        to: &str,
    ) -> Result<crate::finance_reports::Reconciliation, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_reconciliation(from, to)
    }
    pub fn finance_export(
        &self,
        report: &str,
        from: &str,
        to: &str,
    ) -> Result<crate::finance_reports::FinanceExport, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.finance_export(report, from, to)
    }
    pub fn list_expenses(
        &self,
        from: &str,
        to: &str,
    ) -> Result<Vec<crate::finance::Expense>, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.list_expenses(from, to)
    }
    pub fn list_cash_movements(
        &self,
        from: &str,
        to: &str,
    ) -> Result<Vec<crate::finance::CashMovement>, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.list_cash_movements(from, to)
    }
    pub fn finance_expense_approvers(
        &self,
    ) -> Result<Vec<crate::finance::ExpenseApprover>, StoreError> {
        self.require(Permission::ManageExpenses)?;
        self.store.expense_approvers()
    }
    pub fn post_expense(
        &mut self,
        request: crate::finance::PostExpense,
    ) -> Result<crate::finance::Expense, StoreError> {
        self.require(Permission::ManageExpenses)?;
        self.store.post_expense(request)
    }
    pub fn reverse_expense(
        &mut self,
        request: crate::finance::ReverseExpense,
    ) -> Result<crate::finance::ExpenseReversal, StoreError> {
        self.require(Permission::ReverseExpenses)?;
        self.store.reverse_expense(request)
    }
    pub fn post_cash_movement(
        &mut self,
        request: crate::finance::PostCashMovement,
    ) -> Result<crate::finance::CashMovement, StoreError> {
        self.require(Permission::ManageCashbook)?;
        self.store.post_cash_movement(request)
    }
    pub fn post_opening_cost(
        &mut self,
        request: crate::finance::PostOpeningCost,
    ) -> Result<crate::finance::OpeningCost, StoreError> {
        self.require(Permission::ValueInventory)?;
        self.store.post_opening_cost(request)
    }
    pub fn read_gst_config(&self) -> Result<crate::gst::GstConfig, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.read_gst_config(&self.store.1)
    }
    pub fn save_gst_config(
        &mut self,
        request: crate::gst::SaveGstConfig,
    ) -> Result<crate::gst::GstConfig, StoreError> {
        self.require(Permission::Settings)?;
        self.store.save_gst_config(&self.store.1, request)
    }
    pub fn save_product_tax(
        &mut self,
        request: crate::gst::SaveProductTax,
    ) -> Result<crate::gst::ProductTax, StoreError> {
        self.require(Permission::Settings)?;
        self.store.save_product_tax(&self.store.1, request)
    }
    pub fn list_product_tax(&self) -> Result<Vec<crate::gst::ProductTax>, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store.list_product_tax(&self.store.1)
    }
    pub fn read_gst_document(
        &self,
        document_id: &str,
    ) -> Result<Option<crate::gst::GstDocument>, StoreError> {
        // The store decides the permission from the document's own kind:
        // sale documents are counter business, input-tax documents are not.
        self.store.read_gst_document(&self.store.1, document_id)
    }
    pub fn discount_approvers(&self) -> Result<Vec<crate::finance::ExpenseApprover>, StoreError> {
        self.require(Permission::Sell)?;
        self.store.discount_approvers()
    }
    pub fn list_supplier_invoice_tax(
        &self,
        supplier_id: &str,
    ) -> Result<Vec<crate::purchasing::SupplierInvoiceTaxStatus>, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.require(Permission::ManageSuppliers)?;
        self.store.list_supplier_invoice_tax(supplier_id)
    }
    pub fn record_supplier_tax(
        &mut self,
        request: crate::gst::SupplierTaxInput,
    ) -> Result<crate::gst::GstDocument, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.require(Permission::ManageSuppliers)?;
        self.store.record_supplier_tax(&self.store.1, request)
    }
    pub fn check_gstin(&self, gstin: &str) -> Result<crate::gst::GstinCheck, StoreError> {
        self.require(Permission::View)?;
        self.store.gstin_check(gstin)
    }
    pub fn gst_report(&self, from: &str, to: &str) -> Result<crate::gst::GstReport, StoreError> {
        self.require(Permission::FinanceRead)?;
        self.store
            .gst_report(self.store.1.as_ref().ok_or(StoreError::Locked)?, from, to)
    }
    pub fn post_local_sale(
        &mut self,
        request: crate::gst::GstSaleRequest,
    ) -> Result<crate::billing::Invoice, StoreError> {
        self.require(Permission::Sell)?;
        self.store.post_gst_sale(request)
    }

    fn read<T>(
        &self,
        permission: Permission,
        operation: impl FnOnce(&Store) -> Result<T, StoreError>,
    ) -> Result<T, StoreError> {
        self.require(permission)?;
        let tx = self.store.0.unchecked_transaction()?;
        identity::verify(
            &tx,
            self.store.1.as_ref().ok_or(StoreError::Locked)?,
            permission,
        )?;
        let result = operation(&self.store)?;
        tx.commit()?;
        Ok(result)
    }
    pub fn load(&self) -> Result<Snapshot, StoreError> {
        self.require(Permission::View)?;
        self.read(Permission::View, |s| {
            let mut snapshot = s.load()?;
            let principal = identity::verify(
                &s.0,
                s.1.as_ref().ok_or(StoreError::Locked)?,
                Permission::View,
            )?;
            if principal.role != identity::Role::Owner {
                if let Some(draft) = snapshot.draft.as_mut() {
                    draft.note.clear();
                }
            }
            Ok(snapshot)
        })
    }

    pub fn save(&mut self, expected_revision: i64, draft: Draft) -> Result<Snapshot, StoreError> {
        self.require(Permission::Settings)?;
        self.store.save(expected_revision, draft)
    }

    pub fn saved_copies(&self) -> Result<Vec<SavedCopy>, StoreError> {
        self.require(Permission::Settings)?;
        self.read(Permission::Settings, |s| s.saved_copies())
    }

    pub fn list_products(&self) -> Result<Vec<Product>, StoreError> {
        self.require(Permission::View)?;
        self.read(Permission::View, |s| s.list_products())
    }

    pub fn add_product(&mut self, request: AddProduct) -> Result<Product, StoreError> {
        self.require(Permission::AddItem)?;
        if request.tax.is_some() {
            self.require(Permission::Settings)?;
        }
        self.store.add_product(request)
    }

    pub fn pending_inventory(
        &self,
    ) -> Result<Option<crate::inventory_recovery::InventoryReceipt>, StoreError> {
        self.require(Permission::View)?;
        self.store.pending_inventory()
    }
    pub fn acknowledge_inventory(&mut self, operation_id: &str) -> Result<(), StoreError> {
        self.require(Permission::View)?;
        self.store.acknowledge_inventory(operation_id)
    }
    pub fn adjust_stock(&mut self, request: AdjustStock) -> Result<Product, StoreError> {
        self.require(Permission::CorrectStock)?;
        self.store.adjust_stock(request)
    }

    pub fn restore(
        &mut self,
        expected_revision: i64,
        source_revision: i64,
    ) -> Result<Snapshot, StoreError> {
        self.require(Permission::Settings)?;
        self.store.restore(expected_revision, source_revision)
    }
}
fn hasher() -> Result<Argon2<'static>, StoreError> {
    Ok(Argon2::new(
        Algorithm::Argon2id,
        Version::V0x13,
        Params::new(19 * 1024, 2, 1, Some(32)).map_err(|_| StoreError::AccessUnavailable)?,
    ))
}
pub(crate) fn hash_password(password: &str) -> Result<String, StoreError> {
    if password.len() > 512
        || !(10..=128).contains(&password.chars().count())
        || password.trim().is_empty()
    {
        return Err(StoreError::InvalidPassword);
    }
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| StoreError::AccessUnavailable)?;
    let salt = SaltString::encode_b64(&bytes).map_err(|_| StoreError::AccessUnavailable)?;
    Ok(hasher()?
        .hash_password(password.as_bytes(), &salt)
        .map_err(|_| StoreError::AccessUnavailable)?
        .to_string())
}
fn verify_password(password: &str, hash: &str) -> Result<bool, StoreError> {
    if hash.len() > 128 || !hash.starts_with(HASH_PREFIX) {
        return Err(StoreError::AccessUnavailable);
    }
    let parsed = PasswordHash::new(hash).map_err(|_| StoreError::AccessUnavailable)?;
    match hasher()?.verify_password(password.as_bytes(), &parsed) {
        Ok(()) => Ok(true),
        Err(argon2::password_hash::Error::Password) => Ok(false),
        Err(_) => Err(StoreError::AccessUnavailable),
    }
}
#[cfg(test)]
#[path = "authorization_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "credential_tests.rs"]
mod credential_tests;

impl Workspace {
    pub fn hub_admin(&self) -> Result<crate::hub::Document, StoreError> {
        self.require(Permission::Settings)?;
        self.store.hub_admin()
    }
    pub fn hub_configure(
        &mut self,
        enabled: bool,
        tls: Option<(String, String)>,
    ) -> Result<(), StoreError> {
        self.require(Permission::Settings)?;
        self.store.hub_configure(enabled, tls)
    }
    /// TLS material never crosses renderer IPC. The native listener consumes this directly.
    pub fn hub_tls(&self) -> Result<(String, String), StoreError> {
        self.require(Permission::Settings)?;
        self.store.hub_tls()
    }
    pub fn hub_device(
        &mut self,
        id: &str,
        revision: i64,
        actor: Option<&str>,
    ) -> Result<(), StoreError> {
        self.require(Permission::Settings)?;
        self.store.hub_device(id, revision, actor)
    }
    pub fn hub_batches(&self) -> Result<crate::hub::Document, StoreError> {
        self.require(Permission::Sell)?;
        self.store.hub_batches()
    }
    pub fn hub_dispatch(&mut self, id: &str, revision: i64) -> Result<(), StoreError> {
        self.require(Permission::Sell)?;
        self.store.hub_dispatch(id, revision)
    }
    /// Called only by the native HTTPS listener. No financial route exists. Session swaps are
    /// confined to the same native mutex and restored even when authentication is refused.
    pub fn hub_request(
        &mut self,
        path: &str,
        bearer: &str,
        body: crate::hub::Document,
    ) -> Result<crate::hub::Document, StoreError> {
        self.authorize(Permission::View)?; // A locked/idle desktop does not serve mobile operations.
        let enabled: bool = self.store.0.query_row(
            "SELECT enabled FROM local_hub_config WHERE singleton=1",
            [],
            |q| q.get(0),
        )?;
        if !enabled {
            return Err(StoreError::Forbidden);
        }
        if body["version"].as_u64() != Some(1) {
            return Ok(serde_json::json!({"error":"unsupported_version","supported":[1]}));
        }
        if path == "/v1/identity" {
            return self.store.hub_identity();
        }
        let identity = self.store.hub_identity()?;
        if body["businessId"] != identity["businessId"] || body["hubId"] != identity["hubId"] {
            return Err(StoreError::WorkspaceMismatch);
        }
        if path == "/v1/enrol" {
            return self.store.hub_enroll(body);
        }
        let desktop = self.store.1.take();
        let activity = self.last_activity.get();
        let result = (|| {
            if path == "/v1/session" {
                let device = body["deviceId"]
                    .as_str()
                    .ok_or(StoreError::InvalidIdentity)?;
                let username = body["username"]
                    .as_str()
                    .ok_or(StoreError::InvalidIdentity)?;
                let password = body["password"]
                    .as_str()
                    .ok_or(StoreError::InvalidPassword)?;
                let actor = self.store.hub_prelogin(device, bearer)?;
                self.login(username, password)?;
                if self.store.1.as_ref().map(|s| s.actor_id.as_str()) != Some(actor.as_str()) {
                    return Err(StoreError::Forbidden);
                }
                return self.store.hub_session(device, bearer);
            }
            let (session, device) = self.store.hub_authenticate(bearer)?;
            self.store.1 = Some(session);
            if matches!(path, "/v1/submit" | "/v1/kitchen-state") {
                if let Some(id) = body["operationId"].as_str() {
                    if self.store.0.query_row(
                        "SELECT EXISTS(SELECT 1 FROM local_kitchen_assignment_ops WHERE id=?1)",
                        [id],
                        |q| q.get::<_, bool>(0),
                    )? {
                        return Err(StoreError::OperationConflict);
                    }
                }
            }
            match path {
                "/v1/kitchen-assign" => {
                    let r: crate::assignment_recovery::Request = serde_json::from_value(body)?;
                    if r.responsibility.is_some() || r.session_handle.is_some() {
                        return Err(StoreError::Forbidden);
                    }
                    self.store.assignment_execute(&device, r, Some(bearer))
                }
                "/v1/staff-responsibility" => {
                    let r: crate::assignment_recovery::Request = serde_json::from_value(body)?;
                    if r.responsibility.is_none() || r.session_handle.is_some() {
                        return Err(StoreError::InvalidDraft);
                    }
                    self.store.assignment_execute(&device, r, Some(bearer))
                }
                "/v1/assignment-operation" => self.store.assignment_status(
                    &format!("lan:{device}"),
                    body["operationId"]
                        .as_str()
                        .ok_or(StoreError::InvalidDraft)?,
                ),
                "/v1/session-signout" => {
                    let r: crate::assignment_recovery::Request = serde_json::from_value(body)?;
                    if r.session_handle.is_none() {
                        return Err(StoreError::InvalidDraft);
                    }
                    self.store.assignment_execute(&device, r, Some(bearer))
                }
                "/v1/security-history" => self
                    .store
                    .security_history(serde_json::from_value(body["query"].clone())?),
                "/v1/staff-access" => self
                    .store
                    .staff_access(serde_json::from_value(body["query"].clone())?),
                "/v1/kitchen-history" => self
                    .store
                    .kitchen_history(serde_json::from_value(body["query"].clone())?),
                "/v1/workspace" => self.store.restaurant_workspace(),
                "/v1/kitchen-state" => {
                    let r = serde_json::from_value(body)?;
                    self.store.hub_kitchen(&device, r, bearer)
                }
                "/v1/submit" => {
                    let r = serde_json::from_value(body)?;
                    self.store.hub_submit(&device, r, bearer)
                }
                "/v1/operation" => self.store.hub_operation(
                    &device,
                    body["operationId"]
                        .as_str()
                        .ok_or(StoreError::InvalidDraft)?,
                ),
                // --- Phase 21B: mobile purchasing ---------------------------------
                // Every route below is authenticated by the same device session
                // the restaurant routes use. `purchasing_workspace` additionally
                // requires `SupplierRead`, and each write re-runs the native
                // `guard` on the Phase 21A method it delegates to, so a role that
                // lost its permission between the read and the write is refused
                // at the boundary rather than by a hidden button.
                "/v1/purchasing/workspace" => {
                    crate::purchasing_hub::envelope(&body)?;
                    // A workspace read must never carry an authority the caller
                    // claims for itself. Two independent checks are needed and both
                    // are here: the request must not name an actor (that would let a
                    // phone assert an identity), and the supplier read is verified
                    // against the session the hub itself authenticated.
                    if body.get("actorId").is_some() || body.get("role").is_some() {
                        return Err(StoreError::Forbidden);
                    }
                    self.store.purchasing_workspace()
                }
                "/v1/purchasing/order" => {
                    crate::purchasing_hub::envelope(&body)?;
                    self.store
                        .purchasing_order(body["orderId"].as_str().ok_or(StoreError::InvalidDraft)?)
                }
                "/v1/purchasing/statement" => {
                    crate::purchasing_hub::envelope(&body)?;
                    self.store.purchasing_statement(
                        body["supplierId"]
                            .as_str()
                            .ok_or(StoreError::InvalidDraft)?,
                        body["after"].as_i64().unwrap_or(0),
                        body["through"].as_i64(),
                    )
                }
                "/v1/purchasing/submit" => {
                    crate::purchasing_hub::envelope(&body)?;
                    self.store.purchasing_submit(
                        &device,
                        body["operationId"]
                            .as_str()
                            .ok_or(StoreError::InvalidIdentity)?,
                        &body,
                    )
                }
                "/v1/purchasing/operation" => {
                    crate::purchasing_hub::envelope(&body)?;
                    // This is authorised by the device session that the rest of the
                    // hub already authenticated above, exactly like `/v1/operation`.
                    // A lost-acknowledgement recovery read is the one moment the
                    // phone must not be told "unknown"; the journal row is scoped to
                    // that device and employee, so revoking either still refuses it,
                    // and a `not_found` answer never authorises a write on its own.
                    crate::purchasing_hub::operation_status(&self.store, &device, &body)
                }
                _ => Err(StoreError::Forbidden),
            }
        })();
        self.store.1 = desktop;
        self.last_activity.set(activity);
        result
    }
}

impl Workspace {
    /// Passive polling must not renew either renderer idle authority or staff tokens.
    pub fn verify_live_scope(&self, scope: &Scope) -> Result<(), StoreError> {
        self.authorize(Permission::View)?;
        if &identity::scope(&self.store.0)? != scope {
            return Err(StoreError::WorkspaceMismatch);
        }
        Ok(())
    }
    pub fn restaurant_live(&self) -> Result<crate::hub::Document, StoreError> {
        self.authorize(Permission::KitchenView)?;
        self.store.restaurant_workspace()
    }
    pub fn hub_live(&self) -> Result<crate::hub::Document, StoreError> {
        self.authorize(Permission::Settings)?;
        self.store.hub_admin()
    }
}
#[cfg(test)]
mod live_poll_tests {
    use super::*;
    #[test]
    fn passive_reads_do_not_extend_desktop_idle_authority() {
        let mut w = Workspace::new(
            Store::open(
                std::path::Path::new(":memory:"),
                "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
            )
            .unwrap(),
        );
        w.setup("Synthetic live polling password").unwrap();
        let before = w.last_activity.get();
        let scope = w.local_session().unwrap().scope;
        w.verify_live_scope(&scope).unwrap();
        w.restaurant_live().unwrap();
        w.hub_live().unwrap();
        assert_eq!(w.last_activity.get(), before);
    }
    #[test]
    fn expired_desktop_is_not_revived_by_live_scope_checks() {
        let mut w = Workspace::new(
            Store::open(
                std::path::Path::new(":memory:"),
                "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
            )
            .unwrap(),
        );
        w.setup("Synthetic live polling password").unwrap();
        let scope = w.local_session().unwrap().scope;
        w.last_activity
            .set(Instant::now() - Duration::from_secs(901));
        assert!(matches!(
            w.verify_live_scope(&scope),
            Err(StoreError::Locked)
        ));
        assert!(matches!(w.restaurant_live(), Err(StoreError::Locked)));
    }
}
