use soroban_sdk::{Env, Symbol, Vec};

#[derive(Clone, Debug)]
pub struct IndexedEvent {
    pub id: u64,
    pub event_type: Symbol,
    pub timestamp: u64,
    pub data: soroban_sdk::Bytes,
}

pub struct EventIndex;

impl EventIndex {
    pub fn index_event(
        env: &Env,
        event_id: u64,
        event_type: Symbol,
        timestamp: u64,
        data: soroban_sdk::Bytes,
    ) -> Result<(), &'static str> {
        let key = Symbol::new(env, &format!("event_{}", event_id));
        let indexed = IndexedEvent {
            id: event_id,
            event_type,
            timestamp,
            data,
        };
        
        env.storage().persistent().set(&key, &indexed);
        
        // Add to timeline index
        let timeline_key = Symbol::new(env, &format!("timeline_{}", timestamp));
        let mut timeline: Vec<u64> = env
            .storage()
            .persistent()
            .get(&timeline_key)
            .unwrap_or_else(|| Vec::new(env));
        
        timeline.push_back(event_id);
        env.storage().persistent().set(&timeline_key, &timeline);
        
        Ok(())
    }

    pub fn search_by_type(env: &Env, event_type: &Symbol) -> Vec<IndexedEvent> {
        let mut results = Vec::new(env);
        // Simple linear search (would use proper indexing in production)
        // This is a placeholder
        results
    }

    pub fn get_events_in_range(env: &Env, start_time: u64, end_time: u64) -> Vec<IndexedEvent> {
        let mut results = Vec::new(env);
        
        for timestamp in start_time..=end_time {
            let timeline_key = Symbol::new(env, &format!("timeline_{}", timestamp));
            if let Some(events) = env.storage().persistent().get::<_, Vec<u64>>(&timeline_key) {
                for event_id in events.iter() {
                    let key = Symbol::new(env, &format!("event_{}", event_id));
                    if let Some(event) = env.storage().persistent().get::<_, IndexedEvent>(&key) {
                        results.push_back(event);
                    }
                }
            }
        }
        
        results
    }

    pub fn enable_replay(env: &Env, event_id: u64) -> Result<soroban_sdk::Bytes, &'static str> {
        let key = Symbol::new(env, &format!("event_{}", event_id));
        env.storage()
            .persistent()
            .get(&key)
            .map(|e: IndexedEvent| e.data)
            .ok_or("Event not found")
    }
}
