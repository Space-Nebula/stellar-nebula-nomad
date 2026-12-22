#![cfg(test)]

use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{symbol_short, Address, BytesN, Env, Vec};
use stellar_nebula_nomad::{
    compute_commitment, NebulaNomadContract, NebulaNomadContractClient, OracleError, RoundStatus,
    BPS_DENOMINATOR,
};

fn setup() -> (Env, NebulaNomadContractClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.sequence_number = 500;
        li.timestamp = 1_700_000_000;
        li.min_temp_entry_ttl = 100;
        li.min_persistent_entry_ttl = 1_000;
        li.max_entry_ttl = 10_000;
    });
    let contract_id = env.register(NebulaNomadContract, ());
    let client = NebulaNomadContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    (env, client, admin)
}

#[test]
fn full_commit_reveal_oracle_round_and_fairness_verification() {
    let (env, client, admin) = setup();
    let oracle_1 = Address::generate(&env);
    let oracle_2 = Address::generate(&env);
    let oracle_3 = Address::generate(&env);
    let player = Address::generate(&env);

    let mut contributors = Vec::new(&env);
    contributors.push_back(oracle_1.clone());
    contributors.push_back(oracle_2.clone());

    client.init_randomness_oracle(&admin, &contributors, &2u32, &120u64, &120u64);
    client.add_oracle_contributor(&admin, &oracle_3);
    assert_eq!(client.get_oracle_contributors().len(), 3);

    let round_id = client.start_entropy_round(&player, &symbol_short!("loot"));
    assert_eq!(round_id, 1);

    let secret_1 = BytesN::from_array(&env, &[10u8; 32]);
    let salt_1 = BytesN::from_array(&env, &[11u8; 32]);
    let c1 = compute_commitment(&env, round_id, &oracle_1, &secret_1, &salt_1);

    let secret_2 = BytesN::from_array(&env, &[20u8; 32]);
    let salt_2 = BytesN::from_array(&env, &[21u8; 32]);
    let c2 = compute_commitment(&env, round_id, &oracle_2, &secret_2, &salt_2);

    client.commit_entropy(&oracle_1, &round_id, &c1);
    client.commit_entropy(&oracle_2, &round_id, &c2);

    // Move past commit window into reveal window (2 of 3 committed).
    env.ledger().with_mut(|li| {
        li.timestamp = 1_700_000_130;
    });

    client.reveal_entropy(&oracle_1, &round_id, &secret_1, &salt_1);
    client.reveal_entropy(&oracle_2, &round_id, &secret_2, &salt_2);

    let seed = client.finalize_entropy_round(&round_id);
    let round = client.get_entropy_round(&round_id);
    assert_eq!(round.status, RoundStatus::Finalized);
    assert_eq!(round.final_seed, seed);
    assert!(client.verify_round_fairness(&round_id));

    assert_eq!(client.get_randomness_audit_count(), 1);
    let audit = client.get_randomness_audit_entry(&1u64).unwrap();
    assert_eq!(audit.seed, seed);
    assert_eq!(audit.contributor_count, 2);
}

#[test]
fn replay_protection_and_game_mechanics_derivation() {
    let (env, client, _admin) = setup();
    let seed = client.request_random_seed();

    let derived = client.consume_randomness_nonce(&seed, &symbol_short!("vault"), &1u64);
    let replay = client.try_consume_randomness_nonce(&seed, &symbol_short!("vault"), &1u64);
    assert_eq!(replay, Err(Ok(OracleError::ReplayDetected)));

    let roll = client.derive_random_range(&derived, &1u64, &1u64, &100u64);
    assert!((1..=100).contains(&roll));

    assert!(!client.roll_random_bps(&derived, &2u64, &0u32));
    assert!(client.roll_random_bps(&derived, &3u64, &BPS_DENOMINATOR));

    let mut weights = Vec::new(&env);
    weights.push_back(5000u32);
    weights.push_back(3000u32);
    weights.push_back(2000u32);
    let picked = client.select_weighted_random(&derived, &4u64, &weights);
    assert!(picked < 3);
}
