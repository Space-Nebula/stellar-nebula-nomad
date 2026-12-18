# Comprehensive Developer Onboarding Guide

Welcome to `stellar-nebula-nomad`! This guide provides end-to-end instructions for setting up your local environment, building smart contracts, running test suites, deploying to Stellar Soroban networks, and troubleshooting common issues.

---

## 1. Prerequisites & Installation

### Required Toolchain Components
Ensure you have the following installed on your host system:

1. **Rust Toolchain (1.75+ recommended)**:
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   rustup update stable
   ```

2. **WebAssembly Compilation Target**:
   ```bash
   rustup target add wasm32v1-none
   ```

3. **Stellar CLI**:
   ```bash
   cargo install --locked stellar-cli
   ```

4. **Python 3.10+** (for storage-key collision & WASM size checks) and **Docker & Docker Compose** (for running a local Stellar Quickstart node):
   - Install [Docker Desktop](https://www.docker.com/products/docker-desktop/).

---

## 2. Project Structure

The repository is organized as follows:

```
stellar-nebula-nomad/
├── src/                    # Soroban smart contract modules (`soroban-sdk` 28.0)
│   ├── lib.rs              # Root contract facade (`NebulaNomadContract`) & re-exports
│   ├── nebula_explorer.rs  # 16×16 procedural nebula scanning
│   ├── nebula_gen.rs       # Validated anomaly layouts with TTL lifecycle
│   ├── resource_minter/    # Resource minting, balances & supply accounting
│   ├── ship_nft.rs         # Explorer ship NFT minting & transfers
│   ├── nomad_bonding.rs    # Multi-sig cooperative bonds & yield delegation
│   ├── access_control/     # Role-based access control & multisig patterns
│   ├── metadata_resolver.rs# IPFS URI/CID resolution, TTL cache, validation & fallback
│   ├── randomness_oracle.rs# Commit-reveal multi-source randomness oracle & audit trail
│   ├── bug_bounty_payout.rs# On-chain security bounty approvals & timelocked payouts
│   └── ...                 # Economy, staking, DEX, governance, bridge & gameplay modules
├── tests/                  # Grouped integration, security, fuzz, chaos & upgrade tests
├── benches/                # Gas, performance regression & WASM size benchmarks
├── scripts/                # Build, deploy, verify, rollback, backup & storage-key scripts
├── backend/                # Analytics API & WebSocket server
├── frontend/               # Web / PWA client
├── sdk/                    # TypeScript client SDK
├── services/               # Relayer, streaming, webhook & notification services
├── infrastructure/         # Terraform IaC & backup configs
├── monitoring/             # Prometheus, Grafana & Alertmanager stack
├── docs/                   # Documentation hub (`docs/README.md`) & ADRs
├── .github/workflows/      # CI/CD, security, coverage & size-regression pipelines
└── Cargo.toml              # Rust package manifest & test/bench targets
```

Key directories:
- `src/` - All Soroban contract code organized by feature
- `tests/` - Integration tests that verify contract interactions
- `docs/` - User and developer documentation

---

## 3. Development Workflow

### Git Branch Strategy

1. **Create feature branch from main**:
   ```bash
   git checkout main
   git pull upstream main
   git checkout -b feat/short-description
   ```

2. **Commit with descriptive messages**:
   ```bash
   git commit -m "feat(module): description of changes

   - Detailed explanation of what changed
   - Why it was changed
   - Any breaking changes or side effects"
   ```

3. **Push and open Pull Request**:
   ```bash
   git push origin feat/short-description
   ```

### Running Tests During Development

```bash
# Run all tests
cargo test --locked

# Run tests with output
cargo test --locked -- --nocapture

# Run specific test
cargo test --locked test_contract_initialization

# Watch tests (requires cargo-watch)
cargo watch -x 'test --locked'
```

### Using CI

The repository has GitHub Actions CI that runs:
- Unit tests on every push
- Clippy linting checks
- Rustfmt formatting verification
- Documentation builds

Ensure CI passes before requesting review. Fix any lint errors:

```bash
cargo fmt
cargo clippy --fix --allow-dirty
```

---

## 4. Building, Testing, and Linting

### Compilation Commands
- **Check Compilation**:
  ```bash
  cargo check --locked
  ```

- **Build Release WebAssembly Binary**:
  ```bash
  stellar contract build
  ```

- **Optimize WASM Size**:
  ```bash
  stellar contract optimize --wasm target/wasm32v1-none/release/stellar_nebula_nomad.wasm
  ```

### Test Suite Execution
- **Run Full Test Suite**:
  ```bash
  cargo test --all --locked
  ```

- **Run Specific Integration Test Target** (targets are defined in `Cargo.toml`):
  ```bash
  cargo test --locked --test test_dex_integration
  cargo test --locked --test test_metadata_resolver
  cargo test --locked --test test_randomness_oracle
  cargo test --locked --test security_storage_keys
  ```

### Code Formatting, Linting & CI Parity Checks
- **Rustfmt Verification**:
  ```bash
  cargo fmt --all -- --check
  ```

- **Clippy Analysis (Zero Warnings, Pedantic Enabled)**:
  ```bash
  cargo clippy --all-targets --all-features --locked -- -D warnings
  ```

- **Storage-Key Collision Check (Required in CI)**:
  ```bash
  python3 scripts/check_storage_keys.py --strict
  ```

- **Documentation Build Verification**:
  ```bash
  RUSTDOCFLAGS="-D missing_docs" cargo doc --all --no-deps --document-private-items=false --locked
  ```

- **Contract Size Budget (≤ 64 KB Optimized WASM)**:
  ```bash
  python3 scripts/check-wasm-sizes.py
  ```

---

## 5. Deployment to Testnet

### Deploying to Soroban Testnet

1. **Configure Soroban CLI Network**:
   ```bash
   soroban network add --rpc-url https://soroban-testnet.stellar.org:443 --network-passphrase "Test SDF Network ; September 2015" testnet
   ```

2. **Generate / Fund Identity**:
   ```bash
   soroban keys generate developer-identity
   soroban keys fund developer-identity --network testnet
   ```

3. **Deploy WASM Binary**:
   ```bash
   soroban contract deploy \
     --wasm target/wasm32v1-none/release/stellar_nebula_nomad.wasm \
     --source developer-identity \
     --network testnet
   ```

---

## 6. Testing Guide

### Writing Unit Tests

Create tests directly in your contract modules:

```rust
#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::Env;

    #[test]
    fn test_generate_layout() {
        let env = Env::default();
        let admin = Address::generate(&env);
        
        // Initialize contract
        NebulaGen::init(&env, admin.clone(), 16, 8, 32, 86400).unwrap();
        
        // Generate layout
        let caller = Address::generate(&env);
        env.mock_all_auths();
        
        let seed = BytesN::from_array(&env, &[1u8; 32]);
        let layout = NebulaGen::generate_validated_nebula_layout(
            &env, caller, 42, 100, seed
        ).unwrap();
        
        assert_eq!(layout.ship_id, 42);
        assert_eq!(layout.region_id, 100);
        assert!(layout.anomalies.len() > 0);
    }
}
```

### Running Tests

```bash
# Run all tests
cargo test --locked

# Run with output (helpful for debugging)
cargo test --locked -- --nocapture --test-threads=1

# Run tests in a specific target
cargo test --locked --test integration_tests

# Run a specific test by name
cargo test --locked test_generate_layout
```

### Debugging Test Failures

1. **Add println debugging**:
   ```bash
   cargo test --locked -- --nocapture
   ```

2. **Use the Soroban debugging tools**:
   ```bash
   soroban contract invoke --help
   ```

3. **Check error messages carefully** - they indicate validation failures, not internal bugs.

---

## 7. Contribution Guidelines

### Code Style

This project follows the Rust community standards:

- Run `cargo fmt` before committing
- Follow Clippy recommendations: `cargo clippy -- -D warnings`
- Use descriptive names for functions and variables
- Write comments only for non-obvious behavior
- Prefer explicit error handling over panics

### Commit Message Format

Use conventional commits:

```
type(scope): brief description under 50 chars

- Detailed explanation of the change
- Why this change was made
- Any breaking changes

Closes #123
```

Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `chore`, `ci`

Example:
```
feat(nebula_gen): add rate limiting to layout generation

- Prevents DoS attacks by limiting generation frequency
- Configurable per-account rate limits
- Applies cost-based accounting for expensive operations

Closes #170
```

### Pull Request Process

1. Ensure your branch is up to date with main
2. Run full test suite: `cargo test --locked`
3. Run linter: `cargo clippy --all-targets -- -D warnings`
4. Run formatter: `cargo fmt`
5. Create PR with detailed description
6. Respond to reviewer feedback
7. Maintainer merges when approved

---

## 8. Common Pitfalls & Solutions

### Soroban-Specific Issues

| Problem | Cause | Solution |
|---------|-------|----------|
| "wasm32v1-none" target not found | Target not installed | `rustup target add wasm32v1-none` |
| Unexpected rate limiting errors | Rate limiter misconfigured | Check Rate Limiter configuration in tests |
| Layout expires immediately | TTL set to zero | Verify ttl_seconds > 0 |
| "All-zero seed" validation error | Seed bytes are all 0x00 | Use random seed with varied bytes |
| Storage rent exceeded during test | Test creates too much data | Clean up storage in test teardown |

### Memory & Performance

- **Avoid creating large vectors in loops** - use chunked operations
- **Minimize storage I/O** - read once, batch updates
- **Use symbol_short!() for keys** - reduces storage footprint
- **Cache computed values** when used multiple times in same function

### Memory Safety Checks

The `Memory Leak Detection` CI job runs `scripts/valgrind-leak-check.sh` on every
native test binary. Before opening a PR, run the same script locally (requires
`valgrind` and `jq`). It fails only on definite/indirect leaks; Rust test
harnesses intentionally keep some thread-local allocations "still reachable".

Guidelines:

- RAII types (`Vec`, `Map`, `Bytes`) release their buffers on drop; avoid
  duplicating them in loops when a borrow is sufficient.
- Release held guards and rollback state on every error path.
- Do not leak resources across test cases; storage is isolated per test.

### Testing Gotchas

- **Mock auths before calling authenticated functions**: `env.mock_all_auths()` (Soroban SDK 28)
- **Ledger state must be set** via `env.ledger().with_mut(|li| { ... })` before timestamp/TTL-sensitive operations
- **Storage is isolated per test** - no cross-test pollution (good!)
- **Register contract before using client** - `env.register(NebulaNomadContract, ())`
- **Prefix every storage-key enum variant with its module name** (never bare `Admin`, `Config`, `Counter`, etc.) and verify with `python3 scripts/check_storage_keys.py --strict` — see [STORAGE_KEY_CONVENTIONS.md](STORAGE_KEY_CONVENTIONS.md)

---

## 9. Getting Help

### Documentation Resources

- [Soroban Docs](https://developers.stellar.org/docs)
- [Stellar Developer Discord](https://discord.gg/stellar)
- [Soroban Examples](https://github.com/stellar/rs-soroban-sdk/tree/master/soroban-sdk/examples)

### Reporting Bugs

Before reporting:
1. Check if issue already exists in GitHub Issues
2. Reproduce with minimal test case
3. Document Rust version: `rustc --version`
4. Document Soroban CLI version: `soroban --version`

Report in GitHub Issues with:
- Minimal code to reproduce
- Expected vs actual behavior
- Environment info (OS, Rust version, Soroban CLI version)

### Code Examples for Common Developer Tasks

### Example 1: Defining Storage Keys & Contract Methods
```rust
use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

// Always prefix storage key variants with the module name to prevent collisions!
#[contracttype]
pub enum ExampleKey {
    ExampleAdmin,
    ExampleCounter,
}

#[contract]
pub struct NomadContract;

#[contractimpl]
impl NomadContract {
    pub fn initialize(env: Env, admin: Address) {
        admin.require_auth();
        env.storage().instance().set(&ExampleKey::ExampleAdmin, &admin);
        env.storage().instance().set(&ExampleKey::ExampleCounter, &0u32);
    }

    pub fn increment(env: Env) -> u32 {
        let mut count: u32 = env
            .storage()
            .instance()
            .get(&ExampleKey::ExampleCounter)
            .unwrap_or(0);
        count += 1;
        env.storage().instance().set(&ExampleKey::ExampleCounter, &count);
        count
    }
}
```

### Example 2: Writing Soroban Unit Tests
```rust
#[test]
fn test_contract_initialization() {
    let env = Env::default();
    env.mock_all_auths();

    let contract_id = env.register(NomadContract, ());
    let client = NomadContractClient::new(&env, &contract_id);
    let admin = Address::generate(&env);

    client.initialize(&admin);
    let val = client.increment();
    assert_eq!(val, 1);
}
```

---

## 10. Quick Reference Table

| Issue / Error | Cause | Resolution |
| :--- | :--- | :--- |
| `error[E0463]: can't find crate for std` when building WASM | Missing `wasm32v1-none` target | Run `rustup target add wasm32v1-none`. |
| `soroban: command not found` | Cargo binary directory not in system `PATH` | Ensure `~/.cargo/bin` is added to your shell PATH variable. |
| Dependency mismatch on `soroban-sdk` | Unlocked dependencies pulling breaking versions | Always build and test using `cargo check --locked` and `cargo test --locked`. |
| `Error: Storage limit exceeded` during test execution | Soroban ledger storage footprint exceeded | Optimize storage keys using `symbol_short!` and cleanup unused persistent data. |
| Clippy warnings on unused returns | Result returned from contract function ignored | Wrap calls with `let _ = ...` or explicitly return `Result<(), Error>`. |
