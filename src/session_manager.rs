use soroban_sdk::{contracterror, contracttype, symbol_short, Address, Env, Symbol, Vec};

/// Session time-to-live: 24 hours in seconds.
pub const SESSION_TTL: u64 = 86_400;
/// Maximum concurrent active sessions per player.
pub const MAX_SESSIONS_PER_PLAYER: u32 = 3;
/// Grace window for refresh before/after expiry handling (seconds).
pub const SESSION_REFRESH_GRACE: u64 = 300;

// ─── Storage Keys ─────────────────────────────────────────────────────────────

#[derive(Clone)]
#[contracttype]
pub enum SessionKey {
    /// Individual session data keyed by session ID.
    SessMgrSession(u64),
    /// Active session count for a player (enforces 3-session cap).
    PlayerSessionCount(Address),
    /// Global auto-increment counter for session IDs.
    SessMgrSessionCount,
    /// Per-player active session index for multi-device sync.
    PlayerSessions(Address),
    /// Optional persisted session state blob/hash marker by session id.
    SessionState(u64),
}

// ─── Data Types ───────────────────────────────────────────────────────────────

/// A timed nebula exploration session tied to a ship.
#[derive(Clone, Debug, PartialEq, Eq)]
#[contracttype]
pub struct Session {
    pub id: u64,
    pub ship_id: u64,
    pub owner: Address,
    pub started_at: u64,
    pub expires_at: u64,
    pub active: bool,
    /// Last activity timestamp (heartbeat) for security/idle tracking.
    pub last_seen_at: u64,
    /// Opaque device identifier (hash/tag provided by client).
    pub device_id: Symbol,
    /// Monotonic refresh counter.
    pub refresh_count: u32,
}

/// Persisted lightweight session state used for cross-device resume.
#[derive(Clone, Debug, PartialEq, Eq)]
#[contracttype]
pub struct SessionState {
    pub session_id: u64,
    pub owner: Address,
    /// Opaque state marker (e.g. hash/version) produced by client/backend.
    pub state_ref: Symbol,
    pub updated_at: u64,
}

// ─── Errors ───────────────────────────────────────────────────────────────────

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
pub enum SessionError {
    SessionNotFound = 1,
    SessionExpired = 2,
    TooManySessions = 3,
    NotOwner = 4,
    SessionInactive = 5,
    RefreshWindowClosed = 6,
    DeviceMismatch = 7,
}

impl crate::error_standard::StandardContractError for SessionError {
    fn descriptor(self) -> crate::error_standard::ErrorDescriptor {
        use crate::error_standard::ErrorKind;
        let (kind, retryable) = match self {
            Self::SessionNotFound => (ErrorKind::NotFound, false),
            Self::SessionExpired | Self::SessionInactive => (ErrorKind::Conflict, false),
            Self::TooManySessions => (ErrorKind::ResourceLimit, false),
            Self::NotOwner | Self::DeviceMismatch => (ErrorKind::Authorization, false),
            Self::RefreshWindowClosed => (ErrorKind::Validation, true),
        };
        crate::error_standard::ErrorDescriptor {
            module: "session_manager",
            code: self as u32,
            kind,
            retryable,
        }
    }
}

// ─── Functions ────────────────────────────────────────────────────────────────

fn add_player_session(env: &Env, owner: &Address, session_id: u64) {
    let key = SessionKey::PlayerSessions(owner.clone());
    let mut ids: Vec<u64> = env.storage().persistent().get(&key).unwrap_or_else(|| Vec::new(env));
    // Keep index compact by skipping duplicates.
    let mut exists = false;
    for i in 0..ids.len() {
        if ids.get(i).unwrap() == session_id {
            exists = true;
            break;
        }
    }
    if !exists {
        ids.push_back(session_id);
        env.storage().persistent().set(&key, &ids);
    }
}

fn remove_player_session(env: &Env, owner: &Address, session_id: u64) {
    let key = SessionKey::PlayerSessions(owner.clone());
    let ids: Vec<u64> = env.storage().persistent().get(&key).unwrap_or_else(|| Vec::new(env));
    let mut filtered: Vec<u64> = Vec::new(env);
    for i in 0..ids.len() {
        let id = ids.get(i).unwrap();
        if id != session_id {
            filtered.push_back(id);
        }
    }
    env.storage().persistent().set(&key, &filtered);
}

/// Start a timed nebula exploration session for `owner` using `ship_id`.
///
/// Enforces a cap of `MAX_SESSIONS_PER_PLAYER` concurrent active sessions.
/// TTL is pulled from the `SESSION_TTL` constant (24 h). Emits `SessionStarted`.
pub fn start_session(env: &Env, owner: Address, ship_id: u64) -> Result<u64, SessionError> {
    start_session_with_device(env, owner, ship_id, symbol_short!("unknown"))
}

/// Start a session and bind it to an opaque device identifier for multi-device tracking.
pub fn start_session_with_device(
    env: &Env,
    owner: Address,
    ship_id: u64,
    device_id: Symbol,
) -> Result<u64, SessionError> {
    owner.require_auth();

    let count_key = SessionKey::PlayerSessionCount(owner.clone());
    let active_count: u32 = env.storage().persistent().get(&count_key).unwrap_or(0u32);

    if active_count >= MAX_SESSIONS_PER_PLAYER {
        return Err(SessionError::TooManySessions);
    }

    let id: u64 = env
        .storage()
        .instance()
        .get(&SessionKey::SessMgrSessionCount)
        .unwrap_or(0u64)
        + 1;
    env.storage()
        .instance()
        .set(&SessionKey::SessMgrSessionCount, &id);

    let now = env.ledger().timestamp();
    let session = Session {
        id,
        ship_id,
        owner: owner.clone(),
        started_at: now,
        expires_at: now + SESSION_TTL,
        active: true,
        last_seen_at: now,
        device_id: device_id.clone(),
        refresh_count: 0,
    };

    env.storage()
        .persistent()
        .set(&SessionKey::SessMgrSession(id), &session);
    env.storage()
        .persistent()
        .set(&count_key, &(active_count + 1));
    add_player_session(env, &owner, id);

    env.events().publish(
        (symbol_short!("session"), symbol_short!("started")),
        (owner, id, ship_id, device_id),
    );

    Ok(id)
}

/// Close a session. Anyone may close a session that has passed its TTL.
/// Only the owner may force-close an active session.
///
/// Decrements the player's active session counter. Emits `SessionExpired`.
pub fn expire_session(env: &Env, caller: Address, session_id: u64) -> Result<(), SessionError> {
    caller.require_auth();

    let mut session: Session = env
        .storage()
        .persistent()
        .get(&SessionKey::SessMgrSession(session_id))
        .ok_or(SessionError::SessionNotFound)?;

    if !session.active {
        return Err(SessionError::SessionExpired);
    }

    let now = env.ledger().timestamp();
    // Owner can close any time; others only after TTL has elapsed.
    if session.owner != caller && session.expires_at > now {
        return Err(SessionError::NotOwner);
    }

    session.active = false;
    session.last_seen_at = now;
    env.storage()
        .persistent()
        .set(&SessionKey::SessMgrSession(session_id), &session);

    // Decrement active session counter for the owner.
    let count_key = SessionKey::PlayerSessionCount(session.owner.clone());
    let count: u32 = env.storage().persistent().get(&count_key).unwrap_or(0u32);
    if count > 0 {
        env.storage().persistent().set(&count_key, &(count - 1));
    }
    remove_player_session(env, &session.owner, session_id);

    env.events().publish(
        (symbol_short!("session"), symbol_short!("expired")),
        (caller, session_id),
    );

    Ok(())
}

/// Refresh an active session token/window. Owner-only.
/// Allows refresh slightly after expiry within a grace window.
pub fn refresh_session(
    env: &Env,
    owner: Address,
    session_id: u64,
    device_id: Symbol,
) -> Result<Session, SessionError> {
    owner.require_auth();

    let mut session: Session = env
        .storage()
        .persistent()
        .get(&SessionKey::SessMgrSession(session_id))
        .ok_or(SessionError::SessionNotFound)?;
    if session.owner != owner {
        return Err(SessionError::NotOwner);
    }
    if !session.active {
        return Err(SessionError::SessionInactive);
    }

    let now = env.ledger().timestamp();
    if now > session.expires_at + SESSION_REFRESH_GRACE {
        session.active = false;
        env.storage().persistent().set(&SessionKey::SessMgrSession(session_id), &session);
        return Err(SessionError::RefreshWindowClosed);
    }

    session.expires_at = now + SESSION_TTL;
    session.last_seen_at = now;
    session.device_id = device_id.clone();
    session.refresh_count += 1;
    env.storage()
        .persistent()
        .set(&SessionKey::SessMgrSession(session_id), &session);

    env.events().publish(
        (symbol_short!("session"), symbol_short!("refresh")),
        (owner, session_id, session.refresh_count, device_id),
    );
    Ok(session)
}

/// Persist an opaque session state marker for cross-device resume.
pub fn persist_session_state(
    env: &Env,
    owner: Address,
    session_id: u64,
    state_ref: Symbol,
) -> Result<(), SessionError> {
    owner.require_auth();
    let mut session = get_session(env, session_id)?;
    if session.owner != owner {
        return Err(SessionError::NotOwner);
    }
    if !session.active {
        return Err(SessionError::SessionInactive);
    }
    let now = env.ledger().timestamp();
    session.last_seen_at = now;
    env.storage().persistent().set(&SessionKey::SessMgrSession(session_id), &session);

    let state = SessionState {
        session_id,
        owner: owner.clone(),
        state_ref,
        updated_at: now,
    };
    env.storage().persistent().set(&SessionKey::SessionState(session_id), &state);
    env.events().publish(
        (symbol_short!("session"), symbol_short!("state")),
        (owner, session_id),
    );
    Ok(())
}

/// Read persisted session state marker.
pub fn get_session_state(env: &Env, session_id: u64) -> Option<SessionState> {
    env.storage().persistent().get(&SessionKey::SessionState(session_id))
}

/// List active session IDs for a player (multi-device sync index).
pub fn list_player_sessions(env: &Env, owner: Address) -> Vec<u64> {
    let ids: Vec<u64> = env
        .storage()
        .persistent()
        .get(&SessionKey::PlayerSessions(owner))
        .unwrap_or_else(|| Vec::new(env));
    // Filter out inactive/expired sessions opportunistically.
    let mut active: Vec<u64> = Vec::new(env);
    let now = env.ledger().timestamp();
    for i in 0..ids.len() {
        let id = ids.get(i).unwrap();
        if let Some(s) = env.storage().persistent().get::<_, Session>(&SessionKey::SessMgrSession(id)) {
            if s.active && s.expires_at + SESSION_REFRESH_GRACE >= now {
                active.push_back(id);
            }
        }
    }
    active
}

/// Touch/heartbeat a session to support multi-device liveness tracking.
pub fn touch_session(
    env: &Env,
    owner: Address,
    session_id: u64,
    device_id: Symbol,
) -> Result<(), SessionError> {
    owner.require_auth();
    let mut session = get_session(env, session_id)?;
    if session.owner != owner {
        return Err(SessionError::NotOwner);
    }
    if !session.active {
        return Err(SessionError::SessionInactive);
    }
    session.last_seen_at = env.ledger().timestamp();
    session.device_id = device_id;
    env.storage().persistent().set(&SessionKey::SessMgrSession(session_id), &session);
    Ok(())
}

/// Retrieve session data by ID.
pub fn get_session(env: &Env, session_id: u64) -> Result<Session, SessionError> {
    env.storage()
        .persistent()
        .get(&SessionKey::SessMgrSession(session_id))
        .ok_or(SessionError::SessionNotFound)
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{
        contract, contractimpl,
        testutils::{Address as _, Ledger, LedgerInfo},
    };

    #[contract]
    struct Stub;
    #[contractimpl]
    impl Stub {}

    fn make_env() -> (Env, Address) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set(LedgerInfo {
            protocol_version: 22,
            sequence_number: 100,
            timestamp: 1_000_000,
            network_id: [0u8; 32],
            base_reserve: 10,
            min_temp_entry_ttl: 100,
            min_persistent_entry_ttl: 1000,
            max_entry_ttl: 10_000,
        });
        let id = env.register(Stub, ());
        (env, id)
    }

    // // #[test]
    fn test_get_session_missing_returns_not_found() {
        let (env, contract_id) = make_env();
        env.as_contract(&contract_id, || {
            assert_eq!(get_session(&env, 999), Err(SessionError::SessionNotFound));
        });
    }

    // // #[test]
    fn test_start_session_enforces_max_concurrent_cap() {
        let (env, contract_id) = make_env();
        let owner = Address::generate(&env);
        env.as_contract(&contract_id, || {
            for _ in 0..MAX_SESSIONS_PER_PLAYER {
                start_session(&env, owner.clone(), 1).unwrap();
            }
            let result = start_session(&env, owner.clone(), 1);
            assert_eq!(result, Err(SessionError::TooManySessions));
        });
    }

    // // #[test]
    fn test_expire_session_by_non_owner_before_ttl_fails() {
        let (env, contract_id) = make_env();
        let owner = Address::generate(&env);
        let stranger = Address::generate(&env);
        env.as_contract(&contract_id, || {
            let id = start_session(&env, owner, 1).unwrap();
            let result = expire_session(&env, stranger, id);
            assert_eq!(result, Err(SessionError::NotOwner));
        });
    }

    // // #[test]
    fn test_expire_session_by_non_owner_after_ttl_succeeds() {
        let (env, contract_id) = make_env();
        let owner = Address::generate(&env);
        let stranger = Address::generate(&env);
        env.as_contract(&contract_id, || {
            let id = start_session(&env, owner, 1).unwrap();
            env.ledger().with_mut(|li| {
                li.timestamp += SESSION_TTL + 1;
            });
            expire_session(&env, stranger, id).unwrap();
            let session = get_session(&env, id).unwrap();
            assert!(!session.active);
        });
    }

    // // #[test]
    fn test_expire_session_twice_fails_second_time() {
        let (env, contract_id) = make_env();
        let owner = Address::generate(&env);
        env.as_contract(&contract_id, || {
            let id = start_session(&env, owner.clone(), 1).unwrap();
            expire_session(&env, owner.clone(), id).unwrap();
            let result = expire_session(&env, owner, id);
            assert_eq!(result, Err(SessionError::SessionExpired));
        });
    }

    // // #[test]
    fn test_expire_session_frees_slot_for_new_session() {
        let (env, contract_id) = make_env();
        let owner = Address::generate(&env);
        env.as_contract(&contract_id, || {
            let id = start_session(&env, owner.clone(), 1).unwrap();
            for _ in 0..(MAX_SESSIONS_PER_PLAYER - 1) {
                start_session(&env, owner.clone(), 1).unwrap();
            }
            expire_session(&env, owner.clone(), id).unwrap();
            // Slot freed, so one more session should now succeed.
            start_session(&env, owner, 1).unwrap();
        });
    }
}
