# User Onboarding and Interactive Tutorial System

The Stellar Nebula Nomad onboarding system combines an on-chain Soroban state machine (`src/onboarding_tutorial.rs`, wired through `src/lib.rs`) with interactive React onboarding views (`frontend/src/views/OnboardingFlow.tsx`).

## Lifecycle Overview

1. **Profile Initialization (`create_profile_onboarding`)** — Creates a `PlayerProfile`, unlocks Tier-0 (`FLAG_DASHBOARD`), and starts the 5-step tutorial.
2. **Welcome Flow (`complete_welcome` / `skip_welcome`)** — Captures playstyle focus (`0` Explorer, `1` Trader, `2` Combat Pilot, `3` Guild Builder) or records an opt-out skip. Duplicate calls return `OnboardingError::WelcomeAlreadyCompleted`.
3. **Interactive Linear Tutorial (`complete_tutorial_step`)** — Enforces strict step ordering against the active tutorial path (`0..5`, customizable by admin via `set_tutorial_path` with uniqueness & bounds validation). Completing each step credits `STEP_REWARDS = [25, 35, 50, 65, 100]` Cosmic Essence and unlocks the corresponding progressive disclosure tier.
4. **First-Actions Guidance State Machine (`record_first_action` / `get_next_guided_action`)** — Tracks five milestone actions (`ConnectWallet`, `MintFirstShip`, `PerformFirstScan`, `ExecuteFirstTrade`, `JoinOrCreateGuild`), rejects duplicate submissions (`ActionAlreadyCompleted`), and advances progressive disclosure flags.
5. **Progressive Disclosure Milestones (`get_disclosure_status` / `is_feature_unlocked`)** — Gradually reveals platform features through five bitmask flags:
   - `FLAG_DASHBOARD` (`1 << 0`)
   - `FLAG_NEBULA_SCAN` (`1 << 1`)
   - `FLAG_MARKETPLACE` (`1 << 2`)
   - `FLAG_GUILDS` (`1 << 3`)
   - `FLAG_GOVERNANCE_PVP` (`1 << 4`)
6. **Completion Bonus Claim (`claim_completion_reward`)** — Requires `player.require_auth()`, full completion of all 5 tutorial steps (not skipped), and enforces strict anti-double-claim protection (`RewardAlreadyClaimed`). Credits `COMPLETION_BONUS_REWARD` (`250`) once using overflow-checked arithmetic (`checked_add`) and stores a `CompletionRewardClaim` receipt.
7. **Consolidated Read (`get_onboarding_summary`)** — Returns a single `OnboardingSummary` struct for low-latency frontend rendering.

## Storage Keys

All persistent storage keys use short, module-prefixed Soroban symbols (`<= 8` chars) to avoid collisions across the shared contract namespace:

| Key | Purpose |
| --- | --- |
| `("onb_pfl", player)` | `PlayerProfile` |
| `("onb_prg", player)` | `TutorialProgress` |
| `("onb_res", player)` | Cumulative starter resources (`i128`) |
| `("onb_wlc", player)` | `WelcomeState` |
| `("onb_act", player)` | `FirstActionsProgress` |
| `("onb_dsc", player)` | `DisclosureStatus` |
| `("onb_clm", player)` | `CompletionRewardClaim` receipt |
| `("onb_skp", player)` | Tutorial skipped boolean |
| `"onb_init"` / `"onb_adm"` / `"onb_path"` | Module init flag, admin address, active step path |

## Frontend Components

- `WelcomeModal` — Playstyle focus selector with skip support.
- `TutorialWalkthrough` — Progress bar, step cards following `tutorialPath`, linear lock guards, and skip button.
- `FirstActionsChecklist` — Guided checklist highlighting `getNextFirstAction` and showing unlocked disclosure badges.
- `CompletionRewardBanner` — Displays earned starter resources, claim CTA, and claimed status badge.
- `OnboardingFlow` — Full stateful view uniting all components and mirroring contract transition rules.
