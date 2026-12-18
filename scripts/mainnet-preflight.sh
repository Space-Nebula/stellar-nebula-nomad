#!/usr/bin/env bash
set -euo pipefail

# Mainnet Pre-Flight Verification Gate (#721)
# Validates code quality, storage key safety, tests, WASM size budget,
# monitoring definitions, and Stellar Mainnet RPC/Horizon reachability
# before any production deployment is permitted.
#
# Usage:
#   ./scripts/mainnet-preflight.sh [--skip-network] [--skip-tests]

SKIP_NETWORK=false
SKIP_TESTS=false
MAX_WASM_BYTES=65536
SOROBAN_RPC_URL="${SOROBAN_RPC_URL:-https://soroban-mainnet.stellar.org}"
HORIZON_URL="${HORIZON_URL:-https://horizon.stellar.org}"

while [[ $# -gt 0 ]]; do
    case "$1" in
        --skip-network) SKIP_NETWORK=true; shift ;;
        --skip-tests) SKIP_TESTS=true; shift ;;
        *) echo "Unknown option: $1" >&2; exit 1 ;;
    esac
done

PASS_COUNT=0
FAIL_COUNT=0

step_ok() {
    echo "  [OK] $1"
    PASS_COUNT=$((PASS_COUNT + 1))
}

step_fail() {
    echo "  [FAIL] $1" >&2
    FAIL_COUNT=$((FAIL_COUNT + 1))
}

echo "================================================================"
echo "  Stellar Nebula Nomad — Mainnet Pre-Flight Verification Gate"
echo "================================================================"

echo ""
echo "1. Repository hygiene"
if [[ -z "$(git status --porcelain)" ]]; then
    step_ok "Working tree is clean (HEAD=$(git rev-parse --short HEAD))"
else
    step_fail "Working tree has uncommitted changes; commit or stash before mainnet deploy"
fi

echo ""
echo "2. Formatting, lint, and storage-key safety"
if cargo fmt --all -- --check >/dev/null 2>&1; then
    step_ok "cargo fmt --all -- --check"
else
    step_fail "cargo fmt --all -- --check failed"
fi

if cargo clippy --all-targets --all-features --locked -- -D warnings >/dev/null 2>&1; then
    step_ok "cargo clippy --all-targets --all-features --locked -- -D warnings"
else
    step_fail "cargo clippy failed"
fi

if python3 scripts/check_storage_keys.py --strict; then
    step_ok "scripts/check_storage_keys.py --strict"
else
    step_fail "storage key collision check failed"
fi

echo ""
echo "3. Unit and integration test suite"
if [[ "$SKIP_TESTS" == true ]]; then
    echo "  [SKIP] cargo test skipped via --skip-tests"
else
    if cargo test --all --locked; then
        step_ok "cargo test --all --locked"
    else
        step_fail "cargo test --all --locked failed"
    fi
fi

echo ""
echo "4. Release WASM build, optimization, and <= 64 KB size gate"
if command -v stellar >/dev/null 2>&1; then
    CARGO_INCREMENTAL=0 stellar contract build --locked || CARGO_INCREMENTAL=0 stellar contract build
    RAW_WASM="target/wasm32v1-none/release/stellar_nebula_nomad.wasm"
    OPT_WASM="target/wasm32v1-none/release/stellar_nebula_nomad.optimized.wasm"
    stellar contract optimize --wasm "$RAW_WASM" --wasm-out "$OPT_WASM"
    WASM_SIZE=$(wc -c < "$OPT_WASM" | tr -d ' ')
    WASM_SHA=$(sha256sum "$OPT_WASM" | awk '{print $1}')
    echo "  Optimized WASM: ${WASM_SIZE} bytes | SHA-256: ${WASM_SHA}"
    if [[ "$WASM_SIZE" -le "$MAX_WASM_BYTES" ]]; then
        step_ok "Optimized WASM (${WASM_SIZE} bytes) within ${MAX_WASM_BYTES}-byte Soroban limit"
    else
        step_fail "Optimized WASM (${WASM_SIZE} bytes) exceeds ${MAX_WASM_BYTES}-byte limit"
    fi
else
    step_fail "stellar CLI not installed"
fi

echo ""
echo "5. Monitoring configuration validation"
if python3 monitoring/validate-monitoring.py; then
    step_ok "monitoring/validate-monitoring.py"
else
    step_fail "monitoring/validate-monitoring.py failed"
fi

echo ""
echo "6. Stellar Mainnet RPC & Horizon liveness"
if [[ "$SKIP_NETWORK" == true ]]; then
    echo "  [SKIP] Network checks skipped via --skip-network"
else
    if curl -fsS --max-time 10 -X POST "$SOROBAN_RPC_URL" \
        -H "Content-Type: application/json" \
        -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' | grep -q '"healthy"'; then
        step_ok "Soroban Mainnet RPC healthy ($SOROBAN_RPC_URL)"
    else
        step_fail "Soroban Mainnet RPC health check failed ($SOROBAN_RPC_URL)"
    fi

    if curl -fsS --max-time 10 "$HORIZON_URL" | grep -q "Public Global Stellar Network"; then
        step_ok "Horizon Mainnet reachable and network passphrase verified ($HORIZON_URL)"
    else
        step_fail "Horizon Mainnet verification failed ($HORIZON_URL)"
    fi
fi

echo ""
echo "================================================================"
echo "  Pre-Flight Summary: ${PASS_COUNT} passed, ${FAIL_COUNT} failed"
echo "================================================================"

if [[ "$FAIL_COUNT" -ne 0 ]]; then
    echo "Mainnet pre-flight gate BLOCKED. Resolve all failures before deploying." >&2
    exit 1
fi

echo "Mainnet pre-flight gate PASSED. Ready for CONFIRM_MAINNET=YES ./scripts/deploy.sh mainnet ..."
