use soroban_sdk::{Address, BytesN, Env, Symbol};

pub struct ProxyManager;

impl ProxyManager {
    pub fn get_implementation(env: &Env) -> Address {
        env.storage()
            .instance()
            .get(&Symbol::new(env, "implementation"))
            .unwrap_or_else(|| {
                // Return default address
                Address::from_contract_id(&[0u8; 32])
            })
    }

    pub fn set_implementation(env: &Env, admin: &Address, new_impl: &Address) -> Result<(), &'static str> {
        admin.require_auth();
        env.storage()
            .instance()
            .set(&Symbol::new(env, "implementation"), new_impl);
        Ok(())
    }

    pub fn upgrade_contract(
        env: &Env,
        admin: &Address,
        new_wasm_hash: BytesN<32>,
    ) -> Result<(), &'static str> {
        admin.require_auth();
        
        env.deployer()
            .update_current_contract_wasm(new_wasm_hash);
        
        Ok(())
    }

    pub fn enable_emergency_stop(env: &Env, admin: &Address) -> Result<(), &'static str> {
        admin.require_auth();
        env.storage()
            .instance()
            .set(&Symbol::new(env, "stopped"), &true);
        Ok(())
    }

    pub fn disable_emergency_stop(env: &Env, admin: &Address) -> Result<(), &'static str> {
        admin.require_auth();
        env.storage()
            .instance()
            .set(&Symbol::new(env, "stopped"), &false);
        Ok(())
    }

    pub fn is_stopped(env: &Env) -> bool {
        env.storage()
            .instance()
            .get(&Symbol::new(env, "stopped"))
            .unwrap_or(false)
    }

    pub fn preserve_state(env: &Env, state_key: &str, value: &[u8]) {
        env.storage()
            .persistent()
            .set(&Symbol::new(env, &format!("state_{}", state_key)), value);
    }

    pub fn restore_state(env: &Env, state_key: &str) -> Option<soroban_sdk::Bytes> {
        env.storage()
            .persistent()
            .get(&Symbol::new(env, &format!("state_{}", state_key)))
    }
}
