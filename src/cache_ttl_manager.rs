use soroban_sdk::{Bytes, Env, Symbol};

pub struct CacheTtlManager;

impl CacheTtlManager {
    pub fn set_cache_entry(env: &Env, key: &str, value: Bytes, ttl_seconds: u64) -> Result<(), &'static str> {
        let entry_key = Symbol::new(env, &format!("cache_{}", key));
        let ttl_key = Symbol::new(env, &format!("ttl_{}", key));
        
        let expiry = env.ledger().timestamp() + ttl_seconds;
        
        env.storage().persistent().set(&entry_key, &value);
        env.storage().persistent().set(&ttl_key, &expiry);
        
        Ok(())
    }

    pub fn get_cache_entry(env: &Env, key: &str) -> Option<Bytes> {
        let ttl_key = Symbol::new(env, &format!("ttl_{}", key));
        let expiry: u64 = env
            .storage()
            .persistent()
            .get(&ttl_key)
            .unwrap_or(0);
        
        if expiry > env.ledger().timestamp() {
            let entry_key = Symbol::new(env, &format!("cache_{}", key));
            env.storage().persistent().get(&entry_key)
        } else {
            None
        }
    }

    pub fn invalidate_cache(env: &Env, key: &str) {
        let entry_key = Symbol::new(env, &format!("cache_{}", key));
        let ttl_key = Symbol::new(env, &format!("ttl_{}", key));
        
        env.storage().persistent().remove(&entry_key);
        env.storage().persistent().remove(&ttl_key);
    }

    pub fn is_expired(env: &Env, key: &str) -> bool {
        let ttl_key = Symbol::new(env, &format!("ttl_{}", key));
        if let Some(expiry) = env.storage().persistent().get::<_, u64>(&ttl_key) {
            expiry <= env.ledger().timestamp()
        } else {
            true
        }
    }
}
