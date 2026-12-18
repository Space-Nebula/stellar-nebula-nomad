//! Metadata URI resolver with IPFS CID/URI parsing, bounded TTL caching,
//! schema and SHA-256 content integrity validation, media format descriptors,
//! automated pinning triggers, and graceful fallback resolution.

use soroban_sdk::{
    contracterror, contracttype, symbol_short, Address, Bytes, BytesN, Env, String, Vec,
};

/// Maximum number of tokens in a single batch resolve call.
///
/// This is the documented **maximum safe batch size**: at
/// `GAS_PER_METADATA_RESOLVE` gas per item, ten resolutions stay within the
/// `DEFAULT_METADATA_GAS_BUDGET`. Callers that pass their own (smaller) gas
/// budget should use `max_batch_for_budget` to derive a safe size.
pub const MAX_METADATA_BATCH: u32 = 10;

/// Estimated gas (abstract units) consumed resolving a single token's
/// metadata: one persistent storage read plus gateway concatenation. Chosen
/// conservatively so the estimate over-approximates real consumption.
pub const GAS_PER_METADATA_RESOLVE: u64 = 5_000;

/// Default gas budget for a single `batch_resolve_metadata` call.
/// Sized so the maximum safe batch (`MAX_METADATA_BATCH`) fits exactly:
/// `MAX_METADATA_BATCH * GAS_PER_METADATA_RESOLVE`.
pub const DEFAULT_METADATA_GAS_BUDGET: u64 = 50_000;

/// Default IPFS gateway prefix (encoded as UTF-8 bytes): `"https://ipfs.io/ipfs/"`.
pub const DEFAULT_GATEWAY: &[u8] = b"https://ipfs.io/ipfs/";

/// Maximum accepted byte length for a metadata URI or gateway URL.
pub const MAX_URI_BYTES: u32 = 256;

/// Maximum accepted byte length for a metadata `name` field.
pub const MAX_NAME_LEN: u32 = 64;

/// Maximum accepted byte length for a metadata `description` field.
pub const MAX_DESCRIPTION_LEN: u32 = 512;

/// Maximum accepted off-chain metadata payload size (64 KiB).
pub const MAX_METADATA_PAYLOAD_BYTES: u32 = 65_536;

/// Default TTL in seconds for cached resolved metadata entries (1 hour).
pub const DEFAULT_CACHE_TTL_SECS: u64 = 3_600;

/// Maximum configurable cache TTL in seconds (7 days).
pub const MAX_CACHE_TTL_SECS: u64 = 604_800;

/// Default maximum number of entries retained in the bounded metadata cache.
pub const DEFAULT_MAX_CACHE_ENTRIES: u32 = 64;

/// Hard upper bound on cache capacity to keep storage bounded.
pub const MAX_CACHE_ENTRIES_LIMIT: u32 = 256;

/// Current metadata schema version enforced during descriptor validation.
pub const CURRENT_SCHEMA_VERSION: u32 = 1;

// ─── IPFS Pinning Service Integration ───────────────────────────────────────

/// Pin status states returned by the pinning service API.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum PinStatus {
    /// Pin request has been queued but not yet replicated.
    Queued = 0,
    /// Pin is actively being replicated to gateway nodes.
    Pinning = 1,
    /// Pin is fully replicated and guaranteed persistent.
    Pinned = 2,
    /// Pin request failed during replication.
    Failed = 3,
    /// CID is not currently pinned (removed or expired).
    Unpinned = 4,
}

/// Result of a pin status check against the IPFS pinning service.
#[derive(Clone, Debug)]
pub struct PinStatusResult {
    /// The CID that was checked.
    pub cid: String,
    /// Current replication status of the pin.
    pub status: PinStatus,
    /// Number of nodes currently replicating this CID.
    pub pin_count: u32,
    /// Human-readable status message from the pinning API.
    pub status_message: String,
}

/// Configuration keys for the IPFS pinning service.
///
/// Stores the API endpoint URL, authentication token, and pin policy
/// for automated metadata persistence.
#[derive(Clone)]
#[contracttype]
pub enum PinningConfigKey {
    /// Pinning service API base URL (e.g. `"https://api.pinata.cloud"`).
    ApiBaseUrl,
    /// Pinning service API key (stored as contract instance data).
    ApiKey,
    /// Whether automatic pinning is enabled on metadata set.
    AutoPinEnabled,
    /// Number of nodes to replicate to (replication factor).
    ReplicationFactor,
}

/// Default pinning service base URL.
pub const DEFAULT_PINNING_API_URL: &[u8] = b"https://api.pinata.cloud";

/// Default replication factor for pinned metadata objects.
pub const DEFAULT_REPLICATION_FACTOR: u32 = 3;

/// Validate a pinning API token format (non-empty).
fn validate_api_token(token: &Bytes) -> bool {
    token.len() > 0
}

/// Build the CID payload consumed by the off-chain pinning daemon.
fn build_pin_request(cid: &Bytes, _token_id: u64, _replication_factor: u32) -> Bytes {
    cid.clone()
}

/// Emit a pin request event for the off-chain pinning daemon.
///
/// The event `("meta", "pinned")` signals to external infrastructure
/// that the given CID should be uploaded and pinned to the configured
/// IPFS pinning service.
fn emit_pin_request(env: &Env, token_id: u64, cid: &Bytes) {
    env.events().publish(
        (symbol_short!("meta"), symbol_short!("pinned")),
        (token_id, cid.clone()),
    );
}

/// Check whether a CID has been successfully pinned across the node gateway.
///
/// Returns the on-chain replication status updated by the off-chain pinning
/// daemon, defaulting to [`PinStatus::Queued`] if not yet updated.
pub fn check_pin_status(env: &Env, cid: &Bytes) -> Result<PinStatus, MetadataError> {
    if !validate_cid(cid) {
        return Err(MetadataError::InvalidCID);
    }

    let pin_key = MetadataKey::PinStatus(cid.clone());
    let status: u32 = env
        .storage()
        .instance()
        .get(&pin_key)
        .unwrap_or(PinStatus::Queued as u32);

    Ok(match status {
        0 => PinStatus::Queued,
        1 => PinStatus::Pinning,
        2 => PinStatus::Pinned,
        3 => PinStatus::Failed,
        _ => PinStatus::Unpinned,
    })
}

/// Update the pin status for a CID. Callable only by an authorized caller.
pub fn update_pin_status(
    env: &Env,
    caller: &Address,
    cid: Bytes,
    status: PinStatus,
    pin_count: u32,
) {
    caller.require_auth();

    let pin_key = MetadataKey::PinStatus(cid.clone());
    env.storage().instance().set(&pin_key, &(status as u32));

    let count_key = MetadataKey::PinCount(cid.clone());
    env.storage().instance().set(&count_key, &pin_count);

    env.events().publish(
        (symbol_short!("pin"), symbol_short!("status")),
        (cid, status as u32, pin_count),
    );
}

/// Get the number of nodes currently replicating a pinned CID.
pub fn get_pin_count(env: &Env, cid: &Bytes) -> u32 {
    let count_key = MetadataKey::PinCount(cid.clone());
    env.storage().instance().get(&count_key).unwrap_or(0u32)
}

/// Trigger an automatic pin request after metadata is set.
fn trigger_auto_pin(env: &Env, token_id: u64, cid: &Bytes) {
    let auto_enabled: bool = env
        .storage()
        .instance()
        .get(&PinningConfigKey::AutoPinEnabled)
        .unwrap_or(true);

    if auto_enabled {
        emit_pin_request(env, token_id, cid);
    }
}

// ─── Storage Keys ──────────────────────────────────────────────────────────

/// Storage keys for the metadata resolver module.
#[derive(Clone)]
#[contracttype]
pub enum MetadataKey {
    /// IPFS CID for a token: `TokenUri(token_id)`.
    TokenUri(u64),
    /// Configurable IPFS gateway bytes.
    Gateway,
    /// Pin status for a CID (stored by the pinning daemon).
    PinStatus(Bytes),
    /// Pin count — number of nodes replicating a CID.
    PinCount(Bytes),
    /// Bounded TTL cache entry in temporary storage: `MetaCache(token_id)`.
    MetaCache(u64),
    /// FIFO index of token IDs currently present in the bounded cache.
    MetaCacheIndex,
    /// Cache TTL and capacity configuration stored in instance storage.
    MetaCacheConfig,
    /// Fallback metadata CID and format stored in instance storage.
    MetaFallback,
    /// Schema-validated metadata descriptor stored in persistent storage.
    MetaDescriptor(u64),
}

// ─── Errors ───────────────────────────────────────────────────────────────

/// Typed errors returned by the metadata resolver system.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum MetadataError {
    /// CID bytes are empty or invalid.
    InvalidCID = 1,
    /// No metadata stored for the given token ID.
    TokenNotFound = 2,
    /// Metadata has already been set and is immutable after first set.
    AlreadySet = 3,
    /// Batch size exceeds the maximum of 10.
    BatchLimitExceeded = 4,
    /// Estimated gas for the batch exceeds the caller's gas budget.
    GasBudgetExceeded = 5,
    /// Input URI is empty, malformed, oversized, or contains unsafe path segments.
    InvalidUri = 6,
    /// Metadata descriptor failed required field or schema version validation.
    SchemaValidationFailed = 7,
    /// Declared metadata payload exceeds [`MAX_METADATA_PAYLOAD_BYTES`].
    ContentTooLarge = 8,
    /// Computed SHA-256 content hash does not match the expected digest.
    IntegrityMismatch = 9,
    /// Cache TTL or capacity configuration is outside supported bounds.
    InvalidCacheConfig = 10,
    /// Token metadata was not found and no fallback metadata is configured.
    FallbackUnavailable = 11,
    /// Gateway prefix is empty, oversized, or lacks an `http://` / `https://` scheme.
    InvalidGateway = 12,
}

impl crate::error_standard::StandardContractError for MetadataError {
    fn descriptor(self) -> crate::error_standard::ErrorDescriptor {
        use crate::error_standard::ErrorKind;
        let (kind, retryable) = match self {
            Self::InvalidCID
            | Self::InvalidUri
            | Self::SchemaValidationFailed
            | Self::IntegrityMismatch
            | Self::InvalidCacheConfig
            | Self::InvalidGateway => (ErrorKind::Validation, false),
            Self::TokenNotFound | Self::FallbackUnavailable => (ErrorKind::NotFound, false),
            Self::AlreadySet => (ErrorKind::Conflict, false),
            Self::BatchLimitExceeded | Self::GasBudgetExceeded | Self::ContentTooLarge => {
                (ErrorKind::ResourceLimit, false)
            }
        };
        crate::error_standard::ErrorDescriptor {
            module: "metadata_resolver",
            code: self as u32,
            kind,
            retryable,
        }
    }
}

// ─── Data Types ───────────────────────────────────────────────────────────

/// Resolved metadata for a single token.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct TokenMetadata {
    /// The token ID this metadata belongs to.
    pub token_id: u64,
    /// The raw IPFS CID bytes (e.g. `"QmXxx..."` or `"bafy..."`).
    pub cid: Bytes,
    /// The IPFS gateway prefix bytes used for resolution.
    pub gateway: Bytes,
}

/// Recognized URI scheme detected during IPFS URI parsing.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[contracttype]
#[repr(u32)]
pub enum UriScheme {
    /// Bare CID without scheme prefix (`Qm...` or `bafy...`).
    RawCid = 0,
    /// Native IPFS protocol URI (`ipfs://<cid>[/<subpath>]`).
    IpfsProtocol = 1,
    /// Path-style IPFS URI (`/ipfs/<cid>[/<subpath>]`).
    IpfsPath = 2,
    /// HTTPS gateway URI (`https://<host>/ipfs/<cid>[/<subpath>]`).
    HttpsGateway = 3,
}

/// Supported JSON and media asset formats for token metadata descriptors.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[contracttype]
#[repr(u32)]
pub enum MediaFormat {
    /// Canonical JSON metadata document (`application/json`).
    Json = 0,
    /// Raster PNG image (`image/png`).
    Png = 1,
    /// Scalable Vector Graphics (`image/svg+xml`).
    Svg = 2,
    /// WebP image (`image/webp`).
    Webp = 3,
    /// MP4 animation or video (`video/mp4`).
    Mp4 = 4,
    /// Binary glTF 3D ship/nebula model (`model/gltf-binary`).
    Glb = 5,
    /// Audio track or procedural soundscape (`audio/mpeg` or `audio/ogg`).
    Audio = 6,
}

/// Normalized result of parsing an IPFS metadata URI or CID.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct ParsedMetadataUri {
    /// Original URI scheme that was parsed.
    pub scheme: UriScheme,
    /// Extracted and validated IPFS CID bytes.
    pub cid: Bytes,
    /// Optional validated subpath following the CID (empty if none).
    pub subpath: Bytes,
    /// Full resolved gateway URL built using the currently configured gateway.
    pub resolved_url: Bytes,
}

/// Schema-validated metadata descriptor with integrity digest and media format.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct MetadataDescriptor {
    /// Token ID associated with this metadata descriptor.
    pub token_id: u64,
    /// Validated IPFS CID pointing to the canonical metadata document.
    pub cid: Bytes,
    /// Human-readable token name (1..=[`MAX_NAME_LEN`] bytes).
    pub name: String,
    /// Concise description (0..=[`MAX_DESCRIPTION_LEN`] bytes).
    pub description: String,
    /// Validated media asset URI (raw CID, `ipfs://`, `/ipfs/`, or `https://.../ipfs/...`).
    pub media_uri: Bytes,
    /// Media format of the referenced asset.
    pub media_format: MediaFormat,
    /// Declared canonical payload size in bytes (1..=[`MAX_METADATA_PAYLOAD_BYTES`]).
    pub content_size: u32,
    /// SHA-256 integrity hash of the canonical metadata document (must be non-zero).
    pub content_hash: BytesN<32>,
    /// Metadata schema version (must be `>= 1` and `<= CURRENT_SCHEMA_VERSION`).
    pub schema_version: u32,
}

/// Cache policy controlling TTL and maximum retained entries.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct CacheConfig {
    /// Time-to-live for cached metadata entries in seconds.
    pub ttl_secs: u64,
    /// Maximum number of entries retained before FIFO eviction.
    pub max_entries: u32,
}

/// Cached metadata entry stored in temporary storage with explicit expiration.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct CachedMetadata {
    /// Resolved token metadata (token ID, CID, gateway).
    pub metadata: TokenMetadata,
    /// Precomputed full gateway URL (`gateway || cid`).
    pub resolved_url: Bytes,
    /// Ledger timestamp when this cache entry was written.
    pub cached_at: u64,
    /// Ledger timestamp at which this cache entry expires.
    pub expires_at: u64,
    /// SHA-256 content hash if a descriptor is registered, otherwise all zeros.
    pub content_hash: BytesN<32>,
    /// Media format from the registered descriptor, defaulting to [`MediaFormat::Json`].
    pub media_format: MediaFormat,
}

/// Snapshot of current metadata cache occupancy and policy.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct CacheStats {
    /// Number of entries currently tracked in the cache index.
    pub entry_count: u32,
    /// Configured maximum cache capacity.
    pub max_entries: u32,
    /// Configured TTL in seconds.
    pub ttl_secs: u64,
}

/// Fallback metadata record used when a token has no registered metadata.
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct FallbackMetadata {
    /// Fallback IPFS CID bytes.
    pub cid: Bytes,
    /// Media format of the fallback metadata resource.
    pub media_format: MediaFormat,
}

/// Outcome returned by [`resolve_metadata_with_fallback`].
#[derive(Clone, Debug, Eq, PartialEq)]
#[contracttype]
pub struct ResolvedMetadataOutcome {
    /// Resolved token or fallback metadata.
    pub metadata: TokenMetadata,
    /// Full resolved gateway URL.
    pub resolved_url: Bytes,
    /// `true` when fallback metadata was served instead of token-specific metadata.
    pub is_fallback: bool,
    /// Media format of the resolved metadata.
    pub media_format: MediaFormat,
}

// ─── Internal Helpers ────────────────────────────────────────────────────

fn get_gateway(env: &Env) -> Bytes {
    env.storage()
        .instance()
        .get(&MetadataKey::Gateway)
        .unwrap_or_else(|| Bytes::from_slice(env, DEFAULT_GATEWAY))
}

fn get_cache_config(env: &Env) -> CacheConfig {
    env.storage()
        .instance()
        .get(&MetadataKey::MetaCacheConfig)
        .unwrap_or(CacheConfig {
            ttl_secs: DEFAULT_CACHE_TTL_SECS,
            max_entries: DEFAULT_MAX_CACHE_ENTRIES,
        })
}

fn is_base58_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() && !matches!(b, b'0' | b'O' | b'I' | b'l')
}

fn validate_cid(cid: &Bytes) -> bool {
    if cid.len() == 0 || cid.len() > 128 {
        return false;
    }
    let first = cid.get(0).unwrap_or(0);
    let second = cid.get(1).unwrap_or(0);

    // CIDv0: 46 Base58btc bytes starting with "Qm".
    if cid.len() == 46 && first == b'Q' && second == b'm' {
        for i in 0..cid.len() {
            if !is_base58_byte(cid.get(i).unwrap_or(0)) {
                return false;
            }
        }
        return true;
    }

    // CIDv1: starts with 'b' (multibase base32 prefix), 50..=128 ASCII alphanumeric bytes.
    if first == b'b' && cid.len() >= 50 {
        for i in 0..cid.len() {
            let b = cid.get(i).unwrap_or(0);
            if !b.is_ascii_alphanumeric() {
                return false;
            }
        }
        return true;
    }

    false
}

fn starts_with_bytes(haystack: &Bytes, prefix: &[u8]) -> bool {
    let prefix_len = prefix.len() as u32;
    if haystack.len() < prefix_len {
        return false;
    }
    for (i, expected) in prefix.iter().enumerate() {
        if haystack.get(i as u32).unwrap_or(0) != *expected {
            return false;
        }
    }
    true
}

fn find_subslice(haystack: &Bytes, needle: &[u8]) -> Option<u32> {
    let n_len = needle.len() as u32;
    if n_len == 0 || haystack.len() < n_len {
        return None;
    }
    let limit = haystack.len() - n_len;
    for start in 0..=limit {
        let mut matched = true;
        for (offset, expected) in needle.iter().enumerate() {
            if haystack.get(start + offset as u32).unwrap_or(0) != *expected {
                matched = false;
                break;
            }
        }
        if matched {
            return Some(start);
        }
    }
    None
}

fn slice_bytes(env: &Env, src: &Bytes, start: u32, end: u32) -> Bytes {
    let mut out = Bytes::new(env);
    let clamped_end = end.min(src.len());
    for i in start..clamped_end {
        if let Some(b) = src.get(i) {
            out.push_back(b);
        }
    }
    out
}

fn validate_subpath(subpath: &Bytes) -> bool {
    if subpath.len() == 0 {
        return true;
    }
    let mut prev = 0u8;
    for i in 0..subpath.len() {
        let b = subpath.get(i).unwrap_or(0);
        // Reject control characters, whitespace, backslash, and query/fragment delimiters.
        if b <= 0x20 || b >= 0x7f || b == b'\\' {
            return false;
        }
        // Reject parent directory traversal ("..").
        if prev == b'.' && b == b'.' {
            return false;
        }
        prev = b;
    }
    true
}

fn validate_gateway_bytes(gateway: &Bytes) -> bool {
    if gateway.len() == 0 || gateway.len() > MAX_URI_BYTES {
        return false;
    }
    if !(starts_with_bytes(gateway, b"https://") || starts_with_bytes(gateway, b"http://")) {
        return false;
    }
    for i in 0..gateway.len() {
        let b = gateway.get(i).unwrap_or(0);
        if b <= 0x20 || b >= 0x7f {
            return false;
        }
    }
    true
}

fn split_cid_and_subpath(env: &Env, remainder: &Bytes) -> (Bytes, Bytes) {
    let mut slash_pos: Option<u32> = None;
    for i in 0..remainder.len() {
        if remainder.get(i) == Some(b'/') {
            slash_pos = Some(i);
            break;
        }
    }
    match slash_pos {
        Some(pos) => (
            slice_bytes(env, remainder, 0, pos),
            slice_bytes(env, remainder, pos + 1, remainder.len()),
        ),
        None => (remainder.clone(), Bytes::new(env)),
    }
}

fn is_zero_hash(hash: &BytesN<32>) -> bool {
    let raw = hash.to_array();
    for b in raw {
        if b != 0 {
            return false;
        }
    }
    true
}

fn parse_uri_parts(env: &Env, uri: &Bytes) -> Result<(UriScheme, Bytes, Bytes), MetadataError> {
    if uri.len() == 0 || uri.len() > MAX_URI_BYTES {
        return Err(MetadataError::InvalidUri);
    }

    let (scheme, remainder) = if starts_with_bytes(uri, b"ipfs://") {
        let mut after = slice_bytes(env, uri, 7, uri.len());
        if starts_with_bytes(&after, b"ipfs/") {
            after = slice_bytes(env, &after, 5, after.len());
        }
        (UriScheme::IpfsProtocol, after)
    } else if starts_with_bytes(uri, b"/ipfs/") {
        (UriScheme::IpfsPath, slice_bytes(env, uri, 6, uri.len()))
    } else if starts_with_bytes(uri, b"https://") {
        let Some(pos) = find_subslice(uri, b"/ipfs/") else {
            return Err(MetadataError::InvalidUri);
        };
        (
            UriScheme::HttpsGateway,
            slice_bytes(env, uri, pos + 6, uri.len()),
        )
    } else {
        (UriScheme::RawCid, uri.clone())
    };

    let (cid, subpath) = split_cid_and_subpath(env, &remainder);
    if !validate_cid(&cid) || !validate_subpath(&subpath) {
        return Err(MetadataError::InvalidUri);
    }

    Ok((scheme, cid, subpath))
}

fn evict_cache_entry(env: &Env, token_id: u64) {
    env.storage()
        .temporary()
        .remove(&MetadataKey::MetaCache(token_id));
}

fn store_cache_entry(env: &Env, token_id: u64, entry: &CachedMetadata) {
    let config = get_cache_config(env);
    let now = env.ledger().timestamp();

    let index: Vec<u64> = env
        .storage()
        .temporary()
        .get(&MetadataKey::MetaCacheIndex)
        .unwrap_or_else(|| Vec::new(env));

    // Prune expired entries and any existing duplicate for `token_id`.
    let mut active = Vec::new(env);
    for i in 0..index.len() {
        if let Some(existing_id) = index.get(i) {
            if existing_id == token_id {
                continue;
            }
            if let Some(cached) = env
                .storage()
                .temporary()
                .get::<MetadataKey, CachedMetadata>(&MetadataKey::MetaCache(existing_id))
            {
                if now < cached.expires_at {
                    active.push_back(existing_id);
                } else {
                    evict_cache_entry(env, existing_id);
                }
            }
        }
    }

    // Enforce bounded capacity using FIFO eviction of oldest entries.
    let mut trimmed = Vec::new(env);
    let keep_max = config.max_entries.saturating_sub(1);
    let drop_count = active.len().saturating_sub(keep_max);
    for i in 0..active.len() {
        if let Some(existing_id) = active.get(i) {
            if i < drop_count {
                evict_cache_entry(env, existing_id);
            } else {
                trimmed.push_back(existing_id);
            }
        }
    }

    if config.max_entries > 0 {
        trimmed.push_back(token_id);
        env.storage()
            .temporary()
            .set(&MetadataKey::MetaCache(token_id), entry);
        env.storage()
            .temporary()
            .set(&MetadataKey::MetaCacheIndex, &trimmed);
    }
}

// ─── URI Parsing & Gateway Resolution API ────────────────────────────────

/// Build a full gateway URL from `gateway`, `cid`, and an optional `subpath`.
///
/// Ensures a single `/` separator between gateway, CID, and subpath.
pub fn build_gateway_url(
    env: &Env,
    gateway: &Bytes,
    cid: &Bytes,
    subpath: &Bytes,
) -> Result<Bytes, MetadataError> {
    if !validate_gateway_bytes(gateway) {
        return Err(MetadataError::InvalidGateway);
    }
    if !validate_cid(cid) {
        return Err(MetadataError::InvalidCID);
    }
    if !validate_subpath(subpath) {
        return Err(MetadataError::InvalidUri);
    }

    let mut url = gateway.clone();
    let ends_with_slash = url.len() > 0 && url.get(url.len() - 1) == Some(b'/');
    if !ends_with_slash {
        url.push_back(b'/');
    }
    url.append(cid);
    if subpath.len() > 0 {
        url.push_back(b'/');
        url.append(subpath);
    }
    Ok(url)
}

/// Parse an IPFS metadata URI (`ipfs://`, `/ipfs/`, `https://<host>/ipfs/...`,
/// or bare CIDv0/CIDv1) and resolve it against the currently configured gateway.
pub fn parse_metadata_uri(env: &Env, uri: &Bytes) -> Result<ParsedMetadataUri, MetadataError> {
    let (scheme, cid, subpath) = parse_uri_parts(env, uri)?;
    let gateway = get_gateway(env);
    let resolved_url = build_gateway_url(env, &gateway, &cid, &subpath)?;

    Ok(ParsedMetadataUri {
        scheme,
        cid,
        subpath,
        resolved_url,
    })
}

/// Resolve any supported IPFS metadata URI string to a full gateway URL using
/// the contract's currently configured gateway.
pub fn resolve_uri_with_gateway(env: &Env, uri: &Bytes) -> Result<Bytes, MetadataError> {
    let parsed = parse_metadata_uri(env, uri)?;
    Ok(parsed.resolved_url)
}

// ─── Content / Schema Validation & Descriptors ───────────────────────────

/// Validate a [`MetadataDescriptor`] for required fields, bounded lengths,
/// valid CID & media URI, payload size cap, non-zero integrity hash, and
/// supported schema version.
pub fn validate_metadata_descriptor(
    env: &Env,
    descriptor: &MetadataDescriptor,
) -> Result<(), MetadataError> {
    if !validate_cid(&descriptor.cid) {
        return Err(MetadataError::InvalidCID);
    }
    if descriptor.name.len() == 0
        || descriptor.name.len() > MAX_NAME_LEN
        || descriptor.description.len() > MAX_DESCRIPTION_LEN
        || descriptor.schema_version == 0
        || descriptor.schema_version > CURRENT_SCHEMA_VERSION
        || descriptor.content_size == 0
        || is_zero_hash(&descriptor.content_hash)
    {
        return Err(MetadataError::SchemaValidationFailed);
    }
    if descriptor.content_size > MAX_METADATA_PAYLOAD_BYTES {
        return Err(MetadataError::ContentTooLarge);
    }

    // Media URI must be a valid IPFS CID or supported URI scheme.
    parse_uri_parts(env, &descriptor.media_uri)?;

    Ok(())
}

/// Verify that `payload` hashes via SHA-256 to `expected_hash` and stays within
/// [`MAX_METADATA_PAYLOAD_BYTES`].
pub fn verify_content_integrity(
    env: &Env,
    payload: &Bytes,
    expected_hash: &BytesN<32>,
) -> Result<(), MetadataError> {
    if payload.len() == 0 {
        return Err(MetadataError::SchemaValidationFailed);
    }
    if payload.len() > MAX_METADATA_PAYLOAD_BYTES {
        return Err(MetadataError::ContentTooLarge);
    }
    let actual: BytesN<32> = env.crypto().sha256(payload).into();
    if actual != *expected_hash {
        return Err(MetadataError::IntegrityMismatch);
    }
    Ok(())
}

/// Register an immutable, schema-validated [`MetadataDescriptor`] for a token.
///
/// Also binds the token's canonical CID if not already set, triggers automatic
/// pinning, and populates the bounded TTL metadata cache.
pub fn register_metadata_descriptor(
    env: &Env,
    caller: &Address,
    descriptor: MetadataDescriptor,
) -> Result<(), MetadataError> {
    caller.require_auth();
    validate_metadata_descriptor(env, &descriptor)?;

    let token_id = descriptor.token_id;
    let desc_key = MetadataKey::MetaDescriptor(token_id);
    if env.storage().persistent().has(&desc_key) {
        return Err(MetadataError::AlreadySet);
    }

    // If a TokenUri was already set, the descriptor CID must match it.
    if let Some(existing_cid) = env
        .storage()
        .persistent()
        .get::<MetadataKey, Bytes>(&MetadataKey::TokenUri(token_id))
    {
        if existing_cid != descriptor.cid {
            return Err(MetadataError::AlreadySet);
        }
    } else {
        env.storage()
            .persistent()
            .set(&MetadataKey::TokenUri(token_id), &descriptor.cid);
        trigger_auto_pin(env, token_id, &descriptor.cid);
    }

    env.storage().persistent().set(&desc_key, &descriptor);

    // Warm the cache with the newly registered descriptor.
    let gateway = get_gateway(env);
    let resolved_url = build_gateway_url(env, &gateway, &descriptor.cid, &Bytes::new(env))?;
    let now = env.ledger().timestamp();
    let cfg = get_cache_config(env);
    let entry = CachedMetadata {
        metadata: TokenMetadata {
            token_id,
            cid: descriptor.cid.clone(),
            gateway,
        },
        resolved_url,
        cached_at: now,
        expires_at: now.saturating_add(cfg.ttl_secs),
        content_hash: descriptor.content_hash.clone(),
        media_format: descriptor.media_format,
    };
    store_cache_entry(env, token_id, &entry);

    env.events().publish(
        (symbol_short!("meta"), symbol_short!("desc")),
        (token_id, descriptor.cid, descriptor.media_format as u32),
    );

    Ok(())
}

/// Retrieve the registered [`MetadataDescriptor`] for `token_id`.
pub fn get_metadata_descriptor(
    env: &Env,
    token_id: u64,
) -> Result<MetadataDescriptor, MetadataError> {
    env.storage()
        .persistent()
        .get(&MetadataKey::MetaDescriptor(token_id))
        .ok_or(MetadataError::TokenNotFound)
}

// ─── Core Public API ─────────────────────────────────────────────────────

/// Set the IPFS CID for a token. Immutable after the first call.
///
/// Accepts either a raw CIDv0/CIDv1 or a normalized IPFS URI (`ipfs://`,
/// `/ipfs/`, or `https://<host>/ipfs/<cid>`). Stores the extracted CID
/// permanently on-chain, triggers automatic pinning, and emits
/// `("meta", "updated")`.
pub fn set_metadata_uri(
    env: &Env,
    caller: &Address,
    token_id: u64,
    cid: Bytes,
) -> Result<(), MetadataError> {
    caller.require_auth();

    let normalized_cid = if validate_cid(&cid) {
        cid
    } else {
        let (_, extracted, _) = parse_uri_parts(env, &cid).map_err(|_| MetadataError::InvalidCID)?;
        extracted
    };

    if env
        .storage()
        .persistent()
        .has(&MetadataKey::TokenUri(token_id))
    {
        return Err(MetadataError::AlreadySet);
    }

    env.storage()
        .persistent()
        .set(&MetadataKey::TokenUri(token_id), &normalized_cid);

    // Trigger automatic IPFS pinning request for decentralized availability.
    trigger_auto_pin(env, token_id, &normalized_cid);

    env.events().publish(
        (symbol_short!("meta"), symbol_short!("updated")),
        (token_id, normalized_cid, caller.clone()),
    );

    Ok(())
}

/// Resolve full metadata for a token using the configured IPFS gateway.
///
/// Returns [`TokenMetadata`] containing the token ID, raw CID bytes, and
/// the gateway prefix. Callers concatenate gateway + CID to form the URL.
pub fn resolve_metadata(env: &Env, token_id: u64) -> Result<TokenMetadata, MetadataError> {
    let cid: Bytes = env
        .storage()
        .persistent()
        .get(&MetadataKey::TokenUri(token_id))
        .ok_or(MetadataError::TokenNotFound)?;

    Ok(TokenMetadata {
        token_id,
        cid,
        gateway: get_gateway(env),
    })
}

// ─── Bounded TTL Caching & Eviction ──────────────────────────────────────

/// Configure the bounded metadata cache TTL and capacity. Admin-only.
pub fn configure_cache(
    env: &Env,
    admin: &Address,
    ttl_secs: u64,
    max_entries: u32,
) -> Result<(), MetadataError> {
    admin.require_auth();
    if ttl_secs == 0
        || ttl_secs > MAX_CACHE_TTL_SECS
        || max_entries == 0
        || max_entries > MAX_CACHE_ENTRIES_LIMIT
    {
        return Err(MetadataError::InvalidCacheConfig);
    }

    let cfg = CacheConfig {
        ttl_secs,
        max_entries,
    };
    env.storage()
        .instance()
        .set(&MetadataKey::MetaCacheConfig, &cfg);
    Ok(())
}

/// Return current metadata cache occupancy and policy settings.
pub fn get_cache_stats(env: &Env) -> CacheStats {
    let cfg = get_cache_config(env);
    let index: Vec<u64> = env
        .storage()
        .temporary()
        .get(&MetadataKey::MetaCacheIndex)
        .unwrap_or_else(|| Vec::new(env));

    CacheStats {
        entry_count: index.len(),
        max_entries: cfg.max_entries,
        ttl_secs: cfg.ttl_secs,
    }
}

/// Resolve token metadata using the bounded TTL cache.
///
/// Returns the cached [`CachedMetadata`] on a fresh hit matching the active
/// gateway; otherwise resolves from persistent storage, builds the full gateway
/// URL, stores the entry with TTL eviction, and returns it.
pub fn resolve_metadata_cached(env: &Env, token_id: u64) -> Result<CachedMetadata, MetadataError> {
    let now = env.ledger().timestamp();
    let active_gateway = get_gateway(env);

    if let Some(cached) = env
        .storage()
        .temporary()
        .get::<MetadataKey, CachedMetadata>(&MetadataKey::MetaCache(token_id))
    {
        if now < cached.expires_at && cached.metadata.gateway == active_gateway {
            return Ok(cached);
        }
        evict_cache_entry(env, token_id);
    }

    let metadata = resolve_metadata(env, token_id)?;
    let resolved_url = build_gateway_url(env, &metadata.gateway, &metadata.cid, &Bytes::new(env))?;

    let (content_hash, media_format) = match env
        .storage()
        .persistent()
        .get::<MetadataKey, MetadataDescriptor>(&MetadataKey::MetaDescriptor(token_id))
    {
        Some(desc) => (desc.content_hash, desc.media_format),
        None => (BytesN::from_array(env, &[0u8; 32]), MediaFormat::Json),
    };

    let cfg = get_cache_config(env);
    let entry = CachedMetadata {
        metadata,
        resolved_url,
        cached_at: now,
        expires_at: now.saturating_add(cfg.ttl_secs),
        content_hash,
        media_format,
    };

    store_cache_entry(env, token_id, &entry);
    env.events()
        .publish((symbol_short!("meta"), symbol_short!("cached")), token_id);

    Ok(entry)
}

/// Explicitly invalidate a cached metadata entry for `token_id`. Admin-only.
///
/// Returns `true` if a cached entry existed and was removed.
pub fn invalidate_metadata_cache(env: &Env, admin: &Address, token_id: u64) -> bool {
    admin.require_auth();

    let cache_key = MetadataKey::MetaCache(token_id);
    let existed = env.storage().temporary().has(&cache_key);
    if existed {
        env.storage().temporary().remove(&cache_key);
    }

    let index: Vec<u64> = env
        .storage()
        .temporary()
        .get(&MetadataKey::MetaCacheIndex)
        .unwrap_or_else(|| Vec::new(env));

    let mut remaining = Vec::new(env);
    for i in 0..index.len() {
        if let Some(id) = index.get(i) {
            if id != token_id {
                remaining.push_back(id);
            }
        }
    }
    env.storage()
        .temporary()
        .set(&MetadataKey::MetaCacheIndex, &remaining);

    if existed {
        env.events()
            .publish((symbol_short!("meta"), symbol_short!("invld")), token_id);
    }

    existed
}

/// Purge all expired entries from the temporary metadata cache.
///
/// Returns the number of expired entries removed.
pub fn purge_expired_cache(env: &Env) -> u32 {
    let now = env.ledger().timestamp();
    let index: Vec<u64> = env
        .storage()
        .temporary()
        .get(&MetadataKey::MetaCacheIndex)
        .unwrap_or_else(|| Vec::new(env));

    let mut remaining = Vec::new(env);
    let mut purged: u32 = 0;

    for i in 0..index.len() {
        if let Some(id) = index.get(i) {
            let expired = match env
                .storage()
                .temporary()
                .get::<MetadataKey, CachedMetadata>(&MetadataKey::MetaCache(id))
            {
                Some(entry) => now >= entry.expires_at,
                None => true,
            };
            if expired {
                evict_cache_entry(env, id);
                purged = purged.saturating_add(1);
            } else {
                remaining.push_back(id);
            }
        }
    }

    env.storage()
        .temporary()
        .set(&MetadataKey::MetaCacheIndex, &remaining);

    purged
}

// ─── Graceful Failure Handling & Fallback Metadata ───────────────────────

/// Configure global fallback metadata served when a token has no registered
/// metadata URI. Admin-only.
pub fn set_fallback_metadata(
    env: &Env,
    admin: &Address,
    cid: Bytes,
    media_format: MediaFormat,
) -> Result<(), MetadataError> {
    admin.require_auth();
    if !validate_cid(&cid) {
        return Err(MetadataError::InvalidCID);
    }

    let fallback = FallbackMetadata { cid, media_format };
    env.storage()
        .instance()
        .set(&MetadataKey::MetaFallback, &fallback);
    Ok(())
}

/// Return the currently configured [`FallbackMetadata`], if any.
pub fn get_fallback_metadata(env: &Env) -> Option<FallbackMetadata> {
    env.storage().instance().get(&MetadataKey::MetaFallback)
}

/// Resolve token metadata with graceful fallback on missing entries.
///
/// Attempts cached resolution first; if the token has no stored metadata URI,
/// returns the configured [`FallbackMetadata`] with `is_fallback = true` and
/// emits `("meta", "fallbck")`. Returns [`MetadataError::FallbackUnavailable`]
/// if no fallback is configured.
pub fn resolve_metadata_with_fallback(
    env: &Env,
    token_id: u64,
) -> Result<ResolvedMetadataOutcome, MetadataError> {
    match resolve_metadata_cached(env, token_id) {
        Ok(cached) => Ok(ResolvedMetadataOutcome {
            metadata: cached.metadata,
            resolved_url: cached.resolved_url,
            is_fallback: false,
            media_format: cached.media_format,
        }),
        Err(MetadataError::TokenNotFound) => {
            let fallback = get_fallback_metadata(env).ok_or(MetadataError::FallbackUnavailable)?;
            let gateway = get_gateway(env);
            let resolved_url = build_gateway_url(env, &gateway, &fallback.cid, &Bytes::new(env))?;

            env.events().publish(
                (symbol_short!("meta"), symbol_short!("fallbck")),
                (token_id, fallback.cid.clone()),
            );

            Ok(ResolvedMetadataOutcome {
                metadata: TokenMetadata {
                    token_id,
                    cid: fallback.cid,
                    gateway,
                },
                resolved_url,
                is_fallback: true,
                media_format: fallback.media_format,
            })
        }
        Err(err) => Err(err),
    }
}

// ─── Gas Estimation & Budgeting ───────────────────────────────────────────

/// Estimate the gas required to resolve `count` token metadata entries.
///
/// Uses saturating multiplication so an oversized `count` reports the maximum
/// gas rather than overflowing.
pub fn estimate_batch_gas(count: u32) -> u64 {
    u64::from(count).saturating_mul(GAS_PER_METADATA_RESOLVE)
}

/// Largest batch size that fits within `gas_budget`, capped at
/// [`MAX_METADATA_BATCH`]. Returns `0` when the budget cannot afford a single
/// resolution.
pub fn max_batch_for_budget(gas_budget: u64) -> u32 {
    let affordable = gas_budget / GAS_PER_METADATA_RESOLVE;
    affordable.min(u64::from(MAX_METADATA_BATCH)) as u32
}

/// Trim `token_ids` down to the largest prefix that can be safely resolved
/// within `gas_budget`. Lets callers process what fits now and re-submit the
/// remainder, instead of having the whole call fail.
pub fn adjust_batch_to_budget(env: &Env, token_ids: &Vec<u64>, gas_budget: u64) -> Vec<u64> {
    let take = token_ids.len().min(max_batch_for_budget(gas_budget));
    let mut out = Vec::new(env);
    for i in 0..take {
        if let Some(id) = token_ids.get(i) {
            out.push_back(id);
        }
    }
    out
}

/// Batch resolve metadata for up to 10 tokens in a single call.
///
/// Reduces round-trips for fleet/grid display. Estimates gas up-front against
/// [`DEFAULT_METADATA_GAS_BUDGET`] and rejects oversized batches before doing
/// any work. Returns an error if any token ID is not found.
pub fn batch_resolve_metadata(
    env: &Env,
    token_ids: Vec<u64>,
) -> Result<Vec<TokenMetadata>, MetadataError> {
    batch_resolve_metadata_within_budget(env, token_ids, DEFAULT_METADATA_GAS_BUDGET)
}

/// Batch resolve metadata with an explicit `gas_budget`.
///
/// Estimates gas before processing and rejects the call with
/// [`MetadataError::GasBudgetExceeded`] if the estimate exceeds the budget,
/// preventing mid-batch transaction failures and wasted fees. Callers wanting
/// best-effort behaviour should pre-trim with [`adjust_batch_to_budget`].
pub fn batch_resolve_metadata_within_budget(
    env: &Env,
    token_ids: Vec<u64>,
    gas_budget: u64,
) -> Result<Vec<TokenMetadata>, MetadataError> {
    if token_ids.len() > MAX_METADATA_BATCH {
        return Err(MetadataError::BatchLimitExceeded);
    }

    if estimate_batch_gas(token_ids.len()) > gas_budget {
        return Err(MetadataError::GasBudgetExceeded);
    }

    let mut results = Vec::new(env);
    for i in 0..token_ids.len() {
        let token_id = token_ids.get(i).ok_or(MetadataError::TokenNotFound)?;
        let metadata = resolve_metadata(env, token_id)?;
        results.push_back(metadata);
    }

    Ok(results)
}

/// Update the IPFS gateway prefix. Admin-only.
///
/// Allows switching between gateways (e.g. Cloudflare, Pinata, Arweave)
/// without redeploying the contract.
pub fn set_gateway(env: &Env, admin: &Address, gateway: Bytes) {
    admin.require_auth();
    env.storage()
        .instance()
        .set(&MetadataKey::Gateway, &gateway);
}

/// Update the IPFS gateway prefix with strict URL scheme validation. Admin-only.
pub fn set_gateway_validated(
    env: &Env,
    admin: &Address,
    gateway: Bytes,
) -> Result<(), MetadataError> {
    admin.require_auth();
    if !validate_gateway_bytes(&gateway) {
        return Err(MetadataError::InvalidGateway);
    }
    env.storage()
        .instance()
        .set(&MetadataKey::Gateway, &gateway);
    Ok(())
}

/// Return the currently configured IPFS gateway prefix bytes.
pub fn get_current_gateway(env: &Env) -> Bytes {
    get_gateway(env)
}

/// Configure the automatic pinning toggle. Admin-only.
///
/// When enabled (default), every `set_metadata_uri` call emits a
/// `("meta", "pinned")` event that triggers the off-chain pinning daemon.
pub fn set_auto_pin_enabled(env: &Env, admin: &Address, enabled: bool) {
    admin.require_auth();
    env.storage()
        .instance()
        .set(&PinningConfigKey::AutoPinEnabled, &enabled);
}

/// Check whether automatic IPFS pinning is enabled.
pub fn is_auto_pin_enabled(env: &Env) -> bool {
    env.storage()
        .instance()
        .get(&PinningConfigKey::AutoPinEnabled)
        .unwrap_or(true)
}

// ─── Tests ─────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    use soroban_sdk::{contract, Env, Vec};

    #[contract]
    struct MetadataTestContract;

    const VALID_CID_V0: &[u8] = b"QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
    const VALID_CID_V1: &[u8] = b"bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

    fn setup_env(timestamp: u64) -> (Env, Address) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|li| {
            li.timestamp = timestamp;
            li.sequence_number = 100;
            li.min_temp_entry_ttl = 100;
            li.min_persistent_entry_ttl = 1_000;
            li.max_entry_ttl = 10_000;
        });
        let contract_id = env.register(MetadataTestContract, ());
        (env, contract_id)
    }

    proptest! {
        /// Gas estimation is monotonic and matches the per-item cost.
        #[test]
        fn estimate_matches_per_item_cost(count in 0u32..=MAX_METADATA_BATCH) {
            prop_assert_eq!(
                estimate_batch_gas(count),
                u64::from(count) * GAS_PER_METADATA_RESOLVE
            );
        }

        /// The derived max batch never exceeds the hard cap and always fits
        /// within the supplied budget.
        #[test]
        fn max_batch_respects_cap_and_budget(gas_budget in 0u64..=1_000_000u64) {
            let n = max_batch_for_budget(gas_budget);
            prop_assert!(n <= MAX_METADATA_BATCH);
            prop_assert!(estimate_batch_gas(n) <= gas_budget);
        }
    }

    #[test]
    fn default_budget_affords_max_batch() {
        assert_eq!(
            max_batch_for_budget(DEFAULT_METADATA_GAS_BUDGET),
            MAX_METADATA_BATCH
        );
        assert_eq!(
            estimate_batch_gas(MAX_METADATA_BATCH),
            DEFAULT_METADATA_GAS_BUDGET
        );
    }

    #[test]
    fn tiny_budget_affords_nothing() {
        assert_eq!(max_batch_for_budget(GAS_PER_METADATA_RESOLVE - 1), 0);
    }

    #[test]
    fn adjust_batch_trims_to_budget() {
        let env = Env::default();
        let mut ids = Vec::new(&env);
        for i in 0..u64::from(MAX_METADATA_BATCH) {
            ids.push_back(i);
        }
        let trimmed = adjust_batch_to_budget(&env, &ids, GAS_PER_METADATA_RESOLVE * 3);
        assert_eq!(trimmed.len(), 3);
    }

    #[test]
    fn parse_uri_supports_all_ipfs_schemes_and_subpaths() {
        let (env, id) = setup_env(1_700_000_000);
        env.as_contract(&id, || {
            let raw = Bytes::from_slice(&env, VALID_CID_V0);
            let parsed_raw = parse_metadata_uri(&env, &raw).unwrap();
            assert_eq!(parsed_raw.scheme, UriScheme::RawCid);
            assert_eq!(parsed_raw.cid, raw);
            assert_eq!(parsed_raw.subpath.len(), 0);

            let proto = Bytes::from_slice(
                &env,
                b"ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi/ship.json",
            );
            let parsed_proto = parse_metadata_uri(&env, &proto).unwrap();
            assert_eq!(parsed_proto.scheme, UriScheme::IpfsProtocol);
            assert_eq!(parsed_proto.cid, Bytes::from_slice(&env, VALID_CID_V1));
            assert_eq!(parsed_proto.subpath, Bytes::from_slice(&env, b"ship.json"));

            let path = Bytes::from_slice(
                &env,
                b"/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG/img.png",
            );
            let parsed_path = parse_metadata_uri(&env, &path).unwrap();
            assert_eq!(parsed_path.scheme, UriScheme::IpfsPath);
            assert_eq!(parsed_path.cid, Bytes::from_slice(&env, VALID_CID_V0));
            assert_eq!(parsed_path.subpath, Bytes::from_slice(&env, b"img.png"));

            let https = Bytes::from_slice(
                &env,
                b"https://cloudflare-ipfs.com/ipfs/QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG",
            );
            let parsed_https = parse_metadata_uri(&env, &https).unwrap();
            assert_eq!(parsed_https.scheme, UriScheme::HttpsGateway);
            assert_eq!(parsed_https.cid, Bytes::from_slice(&env, VALID_CID_V0));
        });
    }

    #[test]
    fn parse_uri_rejects_traversal_and_malformed_inputs() {
        let (env, id) = setup_env(1_700_000_000);
        env.as_contract(&id, || {
            let traversal = Bytes::from_slice(
                &env,
                b"ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG/../secret",
            );
            assert_eq!(
                parse_metadata_uri(&env, &traversal),
                Err(MetadataError::InvalidUri)
            );

            let bad_https = Bytes::from_slice(&env, b"https://example.com/not-ipfs/abc");
            assert_eq!(
                parse_metadata_uri(&env, &bad_https),
                Err(MetadataError::InvalidUri)
            );

            // Invalid Base58btc character '0' inside CIDv0.
            let bad_cid = Bytes::from_slice(
                &env,
                b"Qm00000000000000000000000000000000000000000000",
            );
            assert_eq!(
                parse_metadata_uri(&env, &bad_cid),
                Err(MetadataError::InvalidUri)
            );
        });
    }

    #[test]
    fn descriptor_validation_and_sha256_integrity() {
        let (env, id) = setup_env(1_700_000_000);
        let caller = Address::generate(&env);

        env.as_contract(&id, || {
            let payload = Bytes::from_slice(&env, br#"{"name":"Nomad Mk-I","class":"Explorer"}"#);
            let hash: BytesN<32> = env.crypto().sha256(&payload).into();

            assert_eq!(verify_content_integrity(&env, &payload, &hash), Ok(()));
            let wrong_hash = BytesN::from_array(&env, &[9u8; 32]);
            assert_eq!(
                verify_content_integrity(&env, &payload, &wrong_hash),
                Err(MetadataError::IntegrityMismatch)
            );

            let descriptor = MetadataDescriptor {
                token_id: 7,
                cid: Bytes::from_slice(&env, VALID_CID_V1),
                name: String::from_str(&env, "Nomad Mk-I"),
                description: String::from_str(&env, "Deep-space explorer vessel"),
                media_uri: Bytes::from_slice(
                    &env,
                    b"ipfs://QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG/ship.glb",
                ),
                media_format: MediaFormat::Glb,
                content_size: payload.len(),
                content_hash: hash.clone(),
                schema_version: CURRENT_SCHEMA_VERSION,
            };

            register_metadata_descriptor(&env, &caller, descriptor.clone()).unwrap();
            let stored = get_metadata_descriptor(&env, 7).unwrap();
            assert_eq!(stored, descriptor);

            // Re-registering fails with AlreadySet.
            assert_eq!(
                register_metadata_descriptor(&env, &caller, descriptor),
                Err(MetadataError::AlreadySet)
            );

            // Oversized payload is rejected.
            let oversized = MetadataDescriptor {
                token_id: 8,
                cid: Bytes::from_slice(&env, VALID_CID_V0),
                name: String::from_str(&env, "TooBig"),
                description: String::from_str(&env, "Oversized metadata"),
                media_uri: Bytes::from_slice(&env, VALID_CID_V0),
                media_format: MediaFormat::Png,
                content_size: MAX_METADATA_PAYLOAD_BYTES + 1,
                content_hash: hash,
                schema_version: CURRENT_SCHEMA_VERSION,
            };
            assert_eq!(
                register_metadata_descriptor(&env, &caller, oversized),
                Err(MetadataError::ContentTooLarge)
            );
        });
    }

    #[test]
    fn bounded_ttl_cache_eviction_expiry_and_invalidation() {
        let (env, id) = setup_env(1_700_000_000);
        let admin = Address::generate(&env);

        env.as_contract(&id, || {
            configure_cache(&env, &admin, 60, 2).unwrap();
            let cid = Bytes::from_slice(&env, VALID_CID_V0);

            set_metadata_uri(&env, &admin, 1, cid.clone()).unwrap();
            set_metadata_uri(&env, &admin, 2, cid.clone()).unwrap();
            set_metadata_uri(&env, &admin, 3, cid).unwrap();

            let c1 = resolve_metadata_cached(&env, 1).unwrap();
            assert_eq!(c1.expires_at, 1_700_000_060);
            let _ = resolve_metadata_cached(&env, 2).unwrap();
            assert_eq!(get_cache_stats(&env).entry_count, 2);

            // Resolving token 3 evicts oldest entry (token 1) to respect max_entries = 2.
            let _ = resolve_metadata_cached(&env, 3).unwrap();
            assert_eq!(get_cache_stats(&env).entry_count, 2);
            assert!(!env.storage().temporary().has(&MetadataKey::MetaCache(1)));
            assert!(env.storage().temporary().has(&MetadataKey::MetaCache(3)));

            // Explicit invalidation removes token 2.
            assert!(invalidate_metadata_cache(&env, &admin, 2));
            assert!(!invalidate_metadata_cache(&env, &admin, 2));
            assert_eq!(get_cache_stats(&env).entry_count, 1);

            // Advancing time past TTL causes purge_expired_cache to clear token 3.
            env.ledger().with_mut(|li| {
                li.timestamp = 1_700_000_120;
            });
            assert_eq!(purge_expired_cache(&env), 1);
            assert_eq!(get_cache_stats(&env).entry_count, 0);
        });
    }

    #[test]
    fn graceful_fallback_when_token_metadata_missing() {
        let (env, id) = setup_env(1_700_000_000);
        let admin = Address::generate(&env);

        env.as_contract(&id, || {
            // Without fallback configured, missing token returns FallbackUnavailable.
            assert_eq!(
                resolve_metadata_with_fallback(&env, 999),
                Err(MetadataError::FallbackUnavailable)
            );

            let fallback_cid = Bytes::from_slice(&env, VALID_CID_V1);
            set_fallback_metadata(&env, &admin, fallback_cid.clone(), MediaFormat::Svg).unwrap();

            let outcome = resolve_metadata_with_fallback(&env, 999).unwrap();
            assert!(outcome.is_fallback);
            assert_eq!(outcome.metadata.token_id, 999);
            assert_eq!(outcome.metadata.cid, fallback_cid);
            assert_eq!(outcome.media_format, MediaFormat::Svg);

            // Once real metadata is registered, is_fallback becomes false.
            let token_cid = Bytes::from_slice(&env, VALID_CID_V0);
            set_metadata_uri(&env, &admin, 999, token_cid.clone()).unwrap();
            let real = resolve_metadata_with_fallback(&env, 999).unwrap();
            assert!(!real.is_fallback);
            assert_eq!(real.metadata.cid, token_cid);
        });
    }
}
