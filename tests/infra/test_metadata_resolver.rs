#![cfg(test)]

use soroban_sdk::testutils::{Address as _, Ledger};
use soroban_sdk::{Address, Bytes, BytesN, Env, String, Vec};
use stellar_nebula_nomad::{
    MediaFormat, MetadataDescriptor, MetadataError, NebulaNomadContract, NebulaNomadContractClient,
    UriScheme, CURRENT_SCHEMA_VERSION,
};

const CID_V0: &[u8] = b"QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
const CID_V1: &[u8] = b"bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

fn setup() -> (Env, NebulaNomadContractClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.sequence_number = 200;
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
fn set_resolve_and_batch_metadata_flow() {
    let (env, client, admin) = setup();
    let uri = Bytes::from_slice(&env, b"ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG");
    client.set_metadata_uri(&admin, &1u64, &uri);

    let resolved = client.resolve_metadata(&1u64);
    assert_eq!(resolved.token_id, 1);
    assert_eq!(resolved.cid, Bytes::from_slice(&env, CID_V0));

    // Second set on the same token must fail with AlreadySet.
    let dup = client.try_set_metadata_uri(&admin, &1u64, &uri);
    assert_eq!(dup, Err(Ok(MetadataError::AlreadySet)));

    // Batch resolve with a second token.
    client.set_metadata_uri(&admin, &2u64, &Bytes::from_slice(&env, CID_V1));
    let mut ids = Vec::new(&env);
    ids.push_back(1u64);
    ids.push_back(2u64);
    let batch = client.batch_resolve_metadata(&ids);
    assert_eq!(batch.len(), 2);
}

#[test]
fn gateway_update_and_uri_parsing() {
    let (env, client, admin) = setup();
    let custom_gw = Bytes::from_slice(&env, b"https://gateway.pinata.cloud/ipfs/");
    client.set_gateway_validated(&admin, &custom_gw);
    assert_eq!(client.get_current_gateway(), custom_gw);

    let bad_gw = Bytes::from_slice(&env, b"ftp://invalid-gateway.example/");
    assert_eq!(
        client.try_set_gateway_validated(&admin, &bad_gw),
        Err(Ok(MetadataError::InvalidGateway))
    );

    let parsed = client.parse_metadata_uri(&Bytes::from_slice(
        &env,
        b"/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG/meta.json",
    ));
    assert_eq!(parsed.scheme, UriScheme::IpfsPath);
    assert_eq!(parsed.cid, Bytes::from_slice(&env, CID_V0));
    let expected = b"https://gateway.pinata.cloud/ipfs/\
        QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG/meta.json";
    assert_eq!(parsed.resolved_url, Bytes::from_slice(&env, expected));
}

#[test]
fn descriptor_integrity_cache_and_fallback_integration() {
    let (env, client, admin) = setup();
    let payload = Bytes::from_slice(&env, br#"{"name":"Nebula Cruiser","tier":"Rare"}"#);
    let digest: BytesN<32> = env.crypto().sha256(&payload).into();

    client.verify_metadata_integrity(&payload, &digest);

    let descriptor = MetadataDescriptor {
        token_id: 42,
        cid: Bytes::from_slice(&env, CID_V1),
        name: String::from_str(&env, "Nebula Cruiser"),
        description: String::from_str(&env, "Rare deep-space exploration cruiser"),
        media_uri: Bytes::from_slice(&env, CID_V0),
        media_format: MediaFormat::Webp,
        content_size: payload.len(),
        content_hash: digest.clone(),
        schema_version: CURRENT_SCHEMA_VERSION,
    };

    client.configure_metadata_cache(&admin, &300u64, &8u32);
    client.register_metadata_descriptor(&admin, &descriptor);

    let stored = client.get_metadata_descriptor(&42u64);
    assert_eq!(stored.media_format, MediaFormat::Webp);
    assert_eq!(stored.content_hash, digest);

    let cached = client.resolve_metadata_cached(&42u64);
    assert_eq!(cached.media_format, MediaFormat::Webp);
    assert_eq!(client.get_metadata_cache_stats().entry_count, 1);

    assert!(client.invalidate_metadata_cache(&admin, &42u64));
    assert_eq!(client.get_metadata_cache_stats().entry_count, 0);

    // Fallback metadata serves missing token IDs gracefully.
    client.set_fallback_metadata(&admin, &Bytes::from_slice(&env, CID_V0), &MediaFormat::Png);
    let fallback = client.resolve_metadata_with_fallback(&777u64);
    assert!(fallback.is_fallback);
    assert_eq!(fallback.media_format, MediaFormat::Png);
    assert_eq!(fallback.metadata.cid, Bytes::from_slice(&env, CID_V0));
}
