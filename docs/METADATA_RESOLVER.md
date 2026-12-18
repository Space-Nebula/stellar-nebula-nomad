# Metadata Resolver System

**Module:** `src/metadata_resolver.rs`  
**Contract Facade:** `src/lib.rs` (`NebulaNomadContract`)  
**Integration Tests:** `tests/infra/test_metadata_resolver.rs`  
**Off-Chain Pinning Utility:** `scripts/pin_metadata.sh`

---

## 1. Overview

The Metadata Resolver provides decentralized, immutable NFT and game-asset metadata resolution on Stellar Soroban. It unifies:

1. **IPFS CID & URI Normalization** — Validates CIDv0 (`Qm...`, 46 Base58btc chars) and CIDv1 (`b...`, 50–128 alphanumeric chars) across raw CIDs, `ipfs://`, `/ipfs/`, and `https://<host>/ipfs/<cid>` gateway URIs, with path-traversal protection.
2. **Gateway Resolution** — Rewrites normalized CIDs and optional subpaths against an admin-configurable gateway prefix (`DEFAULT_GATEWAY = "https://ipfs.io/ipfs/"`).
3. **Bounded TTL Metadata Caching** — Caches resolved metadata entries in Soroban `Temporary` storage with configurable TTL, bounded capacity, FIFO eviction, explicit invalidation, and bulk expiry pruning.
4. **Content & Schema Validation** — Enforces required fields, length bounds, payload size caps (≤ 64 KiB), media format descriptors (`Json`, `Png`, `Svg`, `Webp`, `Mp4`, `Glb`, `Audio`), and SHA-256 content integrity verification.
5. **Graceful Fallback Resolution** — Serves admin-configured fallback metadata when a token has no registered URI instead of breaking client rendering.
6. **Gas-Budgeted Batch Resolution & Auto-Pinning** — Caps batch reads at `MAX_METADATA_BATCH = 10` (`DEFAULT_METADATA_GAS_BUDGET = 50_000`) and emits `("meta", "pinned")` events consumed by off-chain IPFS pinning daemons (`scripts/pin_metadata.sh`).

---

## 2. Supported URI Formats & Validation Rules

| Input Format | `UriScheme` | Example |
|--------------|-------------|---------|
| Raw CID | `UriScheme::RawCid` | `QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG` |
| Native IPFS URI | `UriScheme::IpfsProtocol` | `ipfs://bafy.../ship.json` (also strips redundant `ipfs://ipfs/`) |
| Path-style IPFS URI | `UriScheme::IpfsPath` | `/ipfs/Qm.../preview.png` |
| HTTPS Gateway URI | `UriScheme::HttpsGateway` | `https://gateway.pinata.cloud/ipfs/Qm.../model.glb` |

### Safety Constraints
- Maximum URI / gateway length: `MAX_URI_BYTES = 256`
- Subpaths reject `..` traversal sequences, control characters, whitespace, and backslashes
- Gateways validated via `set_gateway_validated` must begin with `https://` or `http://`

---

## 3. Caching Architecture & Eviction Lifecycle

- **Storage Tier:** `Temporary` storage under `MetadataKey::MetaCache(token_id)` and `MetadataKey::MetaCacheIndex`.
- **Defaults:** `DEFAULT_CACHE_TTL_SECS = 3_600` (1 hour, max 7 days), `DEFAULT_MAX_CACHE_ENTRIES = 64` (hard cap 256).
- **Gateway Coherence:** If the admin switches gateways (`set_gateway` / `set_gateway_validated`), cached entries built with the old gateway are automatically refreshed on the next `resolve_metadata_cached` call.
- **Eviction:** On insert, expired entries are removed first; if capacity is still full, the oldest entry in the FIFO index is evicted.
- **Maintenance:** Admins can invalidate individual entries (`invalidate_metadata_cache`), and any caller can reclaim expired entries with `purge_expired_cache`.

---

## 4. Schema Validation & Content Integrity

`MetadataDescriptor` enforces:
- Valid CID (`cid`) and valid media asset URI (`media_uri`)
- Non-empty `name` (1–64 bytes) and bounded `description` (0–512 bytes)
- `1 <= content_size <= MAX_METADATA_PAYLOAD_BYTES` (65,536 bytes)
- Non-zero 32-byte `content_hash` (SHA-256 digest of the canonical metadata document)
- `schema_version` in `1..=CURRENT_SCHEMA_VERSION` (`1`)
- Typed `media_format: MediaFormat` (`Json`, `Png`, `Svg`, `Webp`, `Mp4`, `Glb`, `Audio`)

Call `verify_content_integrity(env, payload, expected_hash)` (or contract entry point `verify_metadata_integrity`) to confirm off-chain bytes match their registered SHA-256 hash.

---

## 5. Graceful Failure Handling & Fallback Metadata

```rust
// Configure global fallback (admin-only)
client.set_fallback_metadata(&admin, &fallback_cid, &MediaFormat::Svg);

// Resolve any token without failing UI rendering on missing metadata
let outcome = client.resolve_metadata_with_fallback(&token_id);
if outcome.is_fallback {
    // Render placeholder asset while metadata finishes pinning
}
```

When fallback metadata is served, the contract emits `("meta", "fallbck")` with `(token_id, fallback_cid)`. If no fallback is configured, `MetadataError::FallbackUnavailable` is returned.

---

## 6. Error Reference (`MetadataError`)

| Code | Variant | Kind | Description |
|------|---------|------|-------------|
| 1 | `InvalidCID` | Validation | CID failed CIDv0 Base58btc or CIDv1 Base32 validation |
| 2 | `TokenNotFound` | NotFound | No metadata stored for `token_id` |
| 3 | `AlreadySet` | Conflict | Token URI or descriptor is already permanently bound |
| 4 | `BatchLimitExceeded` | ResourceLimit | Batch length exceeded `MAX_METADATA_BATCH` (10) |
| 5 | `GasBudgetExceeded` | ResourceLimit | Estimated batch gas exceeded supplied budget |
| 6 | `InvalidUri` | Validation | URI empty, oversized, unsupported scheme, or unsafe subpath |
| 7 | `SchemaValidationFailed` | Validation | Missing required descriptor fields, invalid schema version, or zero hash |
| 8 | `ContentTooLarge` | ResourceLimit | Payload size exceeds `MAX_METADATA_PAYLOAD_BYTES` (64 KiB) |
| 9 | `IntegrityMismatch` | Validation | Payload SHA-256 does not match `expected_hash` |
| 10 | `InvalidCacheConfig` | Validation | Cache TTL or capacity outside allowed bounds |
| 11 | `FallbackUnavailable` | NotFound | Token metadata absent and no fallback configured |
| 12 | `InvalidGateway` | Validation | Gateway URL empty, oversized, or invalid scheme |

---

## 7. Off-Chain IPFS Pinning Workflow

1. Setting metadata via `set_metadata_uri` or `register_metadata_descriptor` emits `("meta", "pinned")` when `is_auto_pin_enabled` is `true`.
2. Pin assets to Pinata / IPFS Cluster with `./scripts/pin_metadata.sh pin <cid_or_file>` or `./scripts/pin_metadata.sh batch <dir>`.
3. Verify gateway reachability and SHA-256 content digest with `./scripts/pin_metadata.sh verify <cid> <sha256>`.
4. Update on-chain pin durability via `update_pin_status` and query via `check_pin_status` / `get_pin_count`.
