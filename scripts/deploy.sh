#!/usr/bin/env bash
set -euo pipefail

# Deployment automation for Nebula Nomad contract to Soroban.
# Features: build, optimize, deploy, verify, alias, rollback support.
# Usage:
#   ./scripts/deploy.sh [network] [identity] [--with-verify] [--alias NAME] [--bluegreen] [--prod-alias NAME]
# Examples:
#   ./scripts/deploy.sh futurenet default --with-verify
#   ./scripts/deploy.sh testnet admin --alias nebula-v1

NETWORK="${1:-futurenet}"
IDENTITY="${2:-default}"
DO_VERIFY=false
ALIAS=""
BLUEGREEN=false
PROD_ALIAS=""
shift 2 || true

while [[ $# -gt 0 ]]; do
    case "$1" in
        --with-verify) DO_VERIFY=true; shift ;;
        --alias) ALIAS="$2"; shift 2 ;;
        --bluegreen) BLUEGREEN=true; DO_VERIFY=true; shift ;;
        --prod-alias) PROD_ALIAS="$2"; shift 2 ;;
        *) echo "Unknown option: $1"; exit 1 ;;
    esac
done

WASM_PATH="target/wasm32v1-none/release/stellar_nebula_nomad.wasm"
OPT_WASM_PATH="target/wasm32v1-none/release/stellar_nebula_nomad.optimized.wasm"
MAX_WASM_BYTES=65536
DEPLOY_LOG=".deploy-${NETWORK}.log"
ARTIFACTS_DIR="deployment/artifacts/${NETWORK}"

if [ "$NETWORK" = "mainnet" ] && [ "${CONFIRM_MAINNET:-}" != "YES" ]; then
    echo "ERROR: Mainnet deployment requires explicit confirmation." >&2
    echo "Run ./scripts/mainnet-preflight.sh first, then re-run with CONFIRM_MAINNET=YES." >&2
    exit 1
fi

command -v stellar >/dev/null 2>&1 || {
    echo "stellar CLI not found. Install with: cargo install --locked stellar-cli"
    exit 1
}

mkdir -p "$ARTIFACTS_DIR"

echo "==> Building WASM for $NETWORK (identity: $IDENTITY)"
stellar contract build

echo "==> Optimizing WASM"
stellar contract optimize --wasm "$WASM_PATH" --wasm-out "$OPT_WASM_PATH"
DEPLOY_WASM="$OPT_WASM_PATH"

WASM_SIZE=$(wc -c < "$DEPLOY_WASM" | tr -d ' ')
echo "Optimized WASM size: ${WASM_SIZE} bytes (limit: ${MAX_WASM_BYTES} bytes)"
if [ "$WASM_SIZE" -gt "$MAX_WASM_BYTES" ]; then
    echo "ERROR: Optimized WASM (${WASM_SIZE} bytes) exceeds 64 KB limit." >&2
    exit 1
fi

HASH=$(sha256sum "$DEPLOY_WASM" | awk '{print $1}')
echo "WASM SHA256: $HASH"

echo "==> Deploying to network: $NETWORK"
CONTRACT_ID=$(stellar contract deploy \
    --wasm "$DEPLOY_WASM" \
    --source-account "$IDENTITY" \
    --network "$NETWORK" \
    --output json 2>/dev/null | jq -r '.contract_id // .')

if [ -z "$CONTRACT_ID" ]; then
    CONTRACT_ID=$(stellar contract deploy \
        --wasm "$DEPLOY_WASM" \
        --source-account "$IDENTITY" \
        --network "$NETWORK" 2>/dev/null)
fi

echo "Contract deployed: $CONTRACT_ID"

TIMESTAMP=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
echo "$TIMESTAMP | $CONTRACT_ID | $HASH | $IDENTITY" >> "$DEPLOY_LOG"

echo "$CONTRACT_ID" > "${ARTIFACTS_DIR}/latest-id.txt"
echo "$HASH" > "${ARTIFACTS_DIR}/latest-hash.txt"
cp "$DEPLOY_WASM" "${ARTIFACTS_DIR}/stellar_nebula_nomad-${CONTRACT_ID:0:8}.wasm"

if [ -n "$ALIAS" ]; then
    mkdir -p "deployment/aliases"
    echo "$CONTRACT_ID" > "deployment/aliases/${ALIAS}.txt"
    echo "Aliased as: $ALIAS -> $CONTRACT_ID"
fi

VERIFICATION_PASSED=false
if [ "$DO_VERIFY" = true ]; then
    echo "==> Running post-deploy verification..."
    if bash scripts/verify.sh "$NETWORK" "$CONTRACT_ID" "$IDENTITY"; then
        echo "Verification passed."
        VERIFICATION_PASSED=true
    else
        echo "WARNING: Verification failed. Check contract state manually." >&2
    fi
fi

if [ "$BLUEGREEN" = true ]; then
    if [ "$VERIFICATION_PASSED" = true ]; then
        if [ -n "$PROD_ALIAS" ]; then
            echo "==> BlueGreen verification passed. Switching traffic to green deployment..."
            mkdir -p "deployment/aliases"
            echo "$CONTRACT_ID" > "deployment/aliases/${PROD_ALIAS}.txt"
            echo "Traffic switched: $PROD_ALIAS -> $CONTRACT_ID"
        else
            echo "WARNING: --bluegreen flag used but --prod-alias was not specified." >&2
        fi
    else
        echo "==> BlueGreen verification failed. Rolling back green deployment (traffic remains on blue)..."
    fi
fi

echo ""
echo "Deployment complete!"
echo "  Network:    $NETWORK"
echo "  Contract:   $CONTRACT_ID"
echo "  WASM hash:  $HASH"
echo ""
echo "Post-deploy smoke test (manual):"
echo "  stellar contract invoke --id $CONTRACT_ID --source-account $IDENTITY --network $NETWORK --fn get_contract_version"
echo ""
echo "To rollback: ./scripts/rollback.sh $NETWORK $IDENTITY"
