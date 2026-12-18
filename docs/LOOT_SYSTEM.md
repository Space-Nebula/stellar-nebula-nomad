# Loot drops and rewards (#738)

`src/loot_system.rs` builds on the existing provably-fair commit/reveal loot
boxes and adds rarity tiers, registered special items and duplicate protection.

## Provable fairness (unchanged)

1. `loot_create_box` publishes an odds table whose weights sum to exactly
   10,000 basis points and costs loot tokens, never real money.
2. `commit_loot_open` debits earn-only `LootToken` and locks in the oracle seed
   and the player's committed seed hash.
3. `reveal_loot_open` verifies the revealed seed, derives
   `sha256(player_seed || server_seed)`, and maps it onto the public odds table.

`LootToken` can only be increased by `loot_grant_tokens`, an admin/game-logic
path. There is no purchase or transfer route.

## Rarity tiers

`rarity_for_roll(roll_bps)` maps a 0–10,000 roll to five tiers:

| Tier | Roll range (bps) | Share |
| --- | --- | --- |
| Common | 0–6,999 | 70% |
| Uncommon | 7,000–9,499 | 25% |
| Rare | 9,500–9,899 | 4% |
| Epic | 9,900–9,989 | 0.9% |
| Legendary | 9,990–9,999 | 0.1% |

## Special items and duplicate protection

- `loot_register_item` admin-registers a unique `SpecialItem` (name, rarity,
  resource type, amount). Definitions are immutable and readable on-chain.
- `loot_roll_special(player, entropy)` requires the player's signature,
  combines client entropy with the player's pity counter, stores the result as
  a pending roll and returns a `SpecialRoll`. Reaching
  `DEFAULT_PITY_THRESHOLD` (20 opens) guarantees a legendary roll. A new roll
  replaces an unclaimed pending roll.
- `loot_claim_special(player, item_id)` consumes the pending roll and grants
  the item once; an id that was not rolled is rejected. If the player already
  owns it, the duplicate is converted into
  `DUPLICATE_REFUND_TOKENS` (25) non-transferable loot tokens and a
  `("loot", "duprefnd")` event; collections never contain duplicates.
- Ordinary box reveals increment the pity counter; a special-item claim resets
  it. `loot_pity(player)` exposes the counter.

## Events

`("loot", "itemdef")`, `("loot", "rolled")`, `("loot", "grant")`,
`("loot", "unique")`, `("loot", "duprefnd")`, plus the existing `boxtype`,
`commit` and `reveal` events.

## Error codes

Existing `LootError` codes 1–9 are unchanged. New: `ItemNotFound` (10),
`InvalidPityConfig` (11). See `docs/ERROR_CODES.md`.
