export type RewardType = 'revive' | 'doubleScore';
type PortalSdk = {
  gameplayStart?: () => void;
  gameplayStop?: () => void;
  requestRewardedAd?: (type: RewardType, callbacks?: { adStarted?: () => void; adFinished?: () => void; adBreakDone?: (result?: string) => void }) => Promise<boolean | void> | boolean | void;
};

function getPortal(): PortalSdk | undefined {
  const root = globalThis as typeof globalThis & { PokiSDK?: PortalSdk; CrazyGames?: { SDK?: PortalSdk } };
  return root.PokiSDK ?? root.CrazyGames?.SDK;
}
function safelyCall(callback: (() => void) | undefined): void { try { callback?.(); } catch { /* SDKs are optional */ } }
export function gameplayStart(): void { safelyCall(getPortal()?.gameplayStart); }
export function gameplayStop(): void { safelyCall(getPortal()?.gameplayStop); }

export async function requestRewardedAd(type: RewardType): Promise<boolean> {
  try {
    const request = getPortal()?.requestRewardedAd;
    if (!request) return true;
    const result = await request(type);
    return result !== false;
  } catch { return false; }
}
