use soroban_sdk::{contracttype, Env, Symbol};

#[contracttype]
#[derive(Clone, Debug)]
pub struct IndexerEvent {
    pub event_type: Symbol,
    pub data: soroban_sdk::Bytes,
    pub timestamp: u64,
}

pub struct IndexerCallbacks;

impl IndexerCallbacks {
    pub fn process_blockchain_event(env: &Env, event: &IndexerEvent) -> Result<(), &'static str> {
        // Update database
        Self::update_database(env, event)?;
        
        // Trigger notifications
        Self::trigger_notifications(env, event)?;
        
        // Invalidate caches
        Self::invalidate_caches(env, event)?;
        
        Ok(())
    }

    fn update_database(env: &Env, event: &IndexerEvent) -> Result<(), &'static str> {
        let key = Symbol::new(env, &format!("event_{}", event.timestamp));
        env.storage().persistent().set(&key, event);
        Ok(())
    }

    fn trigger_notifications(env: &Env, event: &IndexerEvent) -> Result<(), &'static str> {
        env.events().publish(
            (Symbol::new(env, "event_processed"),),
            (event.event_type.clone(), event.timestamp),
        );
        Ok(())
    }

    fn invalidate_caches(env: &Env, _event: &IndexerEvent) -> Result<(), &'static str> {
        env.storage()
            .instance()
            .set(&Symbol::new(env, "cache_valid"), &false);
        Ok(())
    }

    pub fn get_event(env: &Env, timestamp: u64) -> Option<IndexerEvent> {
        let key = Symbol::new(env, &format!("event_{}", timestamp));
        env.storage().persistent().get(&key)
    }

    pub fn handle_error(env: &Env, error: &str) {
        env.events()
            .publish((Symbol::new(env, "error"),), error);
    }
}
