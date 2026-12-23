use soroban_sdk::{contracttype, Env, Symbol};

#[contracttype]
#[derive(Clone, Debug)]
pub struct Metrics {
    pub total_scn: i128,
    pub failed_scn: i128,
    pub avg_dur: u64,
}

pub struct MetricsExporter;

impl MetricsExporter {
    pub fn export_metrics(env: &Env, metrics: &Metrics) -> Result<(), &'static str> {
        // Use shortened symbol names (max 9 chars)
        env.storage()
            .persistent()
            .set(&Symbol::new(env, "tot_scn"), &metrics.total_scn);
        
        env.storage()
            .persistent()
            .set(&Symbol::new(env, "fail_scn"), &metrics.failed_scn);
        
        env.storage()
            .persistent()
            .set(&Symbol::new(env, "avg_dur"), &metrics.avg_dur);
        
        Ok(())
    }

    pub fn get_total_scn(env: &Env) -> i128 {
        env.storage()
            .persistent()
            .get(&Symbol::new(env, "tot_scn"))
            .unwrap_or(0)
    }

    pub fn get_failed_scn(env: &Env) -> i128 {
        env.storage()
            .persistent()
            .get(&Symbol::new(env, "fail_scn"))
            .unwrap_or(0)
    }

    pub fn get_avg_duration(env: &Env) -> u64 {
        env.storage()
            .persistent()
            .get(&Symbol::new(env, "avg_dur"))
            .unwrap_or(0)
    }
}
