export const TOTAL_TUTORIAL_STEPS = 5;
export const TUTORIAL_STEP_REWARDS: ReadonlyArray<number> = [25, 35, 50, 65, 100];
export const COMPLETION_BONUS_REWARD = 250;

export const FLAG_DASHBOARD = 1 << 0;
export const FLAG_NEBULA_SCAN = 1 << 1;
export const FLAG_MARKETPLACE = 1 << 2;
export const FLAG_GUILDS = 1 << 3;
export const FLAG_GOVERNANCE_PVP = 1 << 4;
export const ALL_DISCLOSURE_FLAGS =
  FLAG_DASHBOARD | FLAG_NEBULA_SCAN | FLAG_MARKETPLACE | FLAG_GUILDS | FLAG_GOVERNANCE_PVP;

export type PlaystyleFocus = 0 | 1 | 2 | 3;

export interface PlaystyleOption {
  id: PlaystyleFocus;
  label: string;
  description: string;
}

export const PLAYSTYLE_OPTIONS: ReadonlyArray<PlaystyleOption> = [
  { id: 0, label: 'Explorer', description: 'Scan uncharted nebulae and discover rare anomalies.' },
  { id: 1, label: 'Trader', description: 'Optimize fuel, ore, and crystal routes on the DEX.' },
  { id: 2, label: 'Combat Pilot', description: 'Upgrade warships and compete in PvP tournaments.' },
  { id: 3, label: 'Guild Builder', description: 'Collaborate on guild quests, housing, and territories.' },
];

export interface TutorialStepDefinition {
  stepId: number;
  title: string;
  description: string;
  actionLabel: string;
  reward: number;
  unlocksLabel: string;
}

export const TUTORIAL_STEPS: ReadonlyArray<TutorialStepDefinition> = [
  {
    stepId: 0,
    title: 'Connect Wallet & Initialize Ship',
    description: 'Link your Stellar wallet and commission your starter nomad vessel.',
    actionLabel: 'Complete Step 1',
    reward: TUTORIAL_STEP_REWARDS[0],
    unlocksLabel: 'Nebula Scanner',
  },
  {
    stepId: 1,
    title: 'Run Your First Nebula Scan',
    description: 'Deploy probes into an outer sector to harvest Cosmic Essence and Fuel.',
    actionLabel: 'Complete Step 2',
    reward: TUTORIAL_STEP_REWARDS[1],
    unlocksLabel: 'Marketplace & Trading',
  },
  {
    stepId: 2,
    title: 'Trade Resources on the Marketplace',
    description: 'Swap harvested materials for upgrades or list surplus ore on the order book.',
    actionLabel: 'Complete Step 3',
    reward: TUTORIAL_STEP_REWARDS[2],
    unlocksLabel: 'Guilds & Alliances',
  },
  {
    stepId: 3,
    title: 'Upgrade Ship Systems',
    description: 'Install an enhanced Quantum Scanner or Thruster module to boost yield.',
    actionLabel: 'Complete Step 4',
    reward: TUTORIAL_STEP_REWARDS[3],
    unlocksLabel: 'Governance & PvP',
  },
  {
    stepId: 4,
    title: 'Join a Guild or Sector Expedition',
    description: 'Team up with fellow nomads to unlock cooperative missions and bonuses.',
    actionLabel: 'Complete Step 5',
    reward: TUTORIAL_STEP_REWARDS[4],
    unlocksLabel: 'Full Command Access',
  },
];

export type FirstActionId = 0 | 1 | 2 | 3 | 4;

export interface FirstActionDefinition {
  id: FirstActionId;
  title: string;
  hint: string;
  unlockFlag: number;
  unlockLabel: string;
}

export const FIRST_ACTIONS: ReadonlyArray<FirstActionDefinition> = [
  {
    id: 0,
    title: 'Connect Stellar Wallet',
    hint: 'Authenticate your Freighter or Albedo wallet address.',
    unlockFlag: FLAG_DASHBOARD,
    unlockLabel: 'Dashboard',
  },
  {
    id: 1,
    title: 'Mint First Ship NFT',
    hint: 'Claim your starter exploration vessel.',
    unlockFlag: FLAG_NEBULA_SCAN,
    unlockLabel: 'Nebula Scan',
  },
  {
    id: 2,
    title: 'Perform First Nebula Scan',
    hint: 'Scan Sector 1 to collect initial Cosmic Essence.',
    unlockFlag: FLAG_MARKETPLACE,
    unlockLabel: 'Marketplace',
  },
  {
    id: 3,
    title: 'Execute First Trade',
    hint: 'Swap fuel or ore in the Stellar Nebula DEX.',
    unlockFlag: FLAG_GUILDS,
    unlockLabel: 'Guilds',
  },
  {
    id: 4,
    title: 'Join or Create a Guild',
    hint: 'Collaborate on cooperative quests and sector control.',
    unlockFlag: FLAG_GOVERNANCE_PVP,
    unlockLabel: 'Governance & PvP',
  },
];

export interface OnboardingClientState {
  welcomed: boolean;
  skippedWelcome: boolean;
  selectedFocus: PlaystyleFocus;
  tutorialPath: number[];
  nextStepIndex: number;
  completedStepMask: number;
  completedStepCount: number;
  tutorialSkipped: boolean;
  firstActionsMask: number;
  disclosureMask: number;
  starterResources: number;
  rewardClaimed: boolean;
  rewardClaimedAt?: number;
}

export function createInitialOnboardingState(
  tutorialPath: number[] = [0, 1, 2, 3, 4],
): OnboardingClientState {
  return {
    welcomed: false,
    skippedWelcome: false,
    selectedFocus: 0,
    tutorialPath,
    nextStepIndex: 0,
    completedStepMask: 0,
    completedStepCount: 0,
    tutorialSkipped: false,
    firstActionsMask: 0,
    disclosureMask: FLAG_DASHBOARD,
    starterResources: 0,
    rewardClaimed: false,
  };
}

export function disclosureMaskForStepCount(completedCount: number): number {
  switch (completedCount) {
    case 0:
      return FLAG_DASHBOARD;
    case 1:
      return FLAG_DASHBOARD | FLAG_NEBULA_SCAN;
    case 2:
      return FLAG_DASHBOARD | FLAG_NEBULA_SCAN | FLAG_MARKETPLACE;
    case 3:
      return FLAG_DASHBOARD | FLAG_NEBULA_SCAN | FLAG_MARKETPLACE | FLAG_GUILDS;
    default:
      return ALL_DISCLOSURE_FLAGS;
  }
}

export function isFeatureFlagUnlocked(disclosureMask: number, flag: number): boolean {
  return (disclosureMask & flag) === flag;
}

export function countSetBits(mask: number): number {
  let n = mask;
  let count = 0;
  while (n > 0) {
    count += n & 1;
    n >>= 1;
  }
  return count;
}

export function getNextFirstAction(firstActionsMask: number): FirstActionDefinition | null {
  for (const action of FIRST_ACTIONS) {
    if ((firstActionsMask & (1 << action.id)) === 0) {
      return action;
    }
  }
  return null;
}

export function canClaimCompletionReward(state: OnboardingClientState): boolean {
  return (
    !state.tutorialSkipped &&
    state.completedStepCount >= TOTAL_TUTORIAL_STEPS &&
    !state.rewardClaimed
  );
}
