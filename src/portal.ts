export type RewardType = 'revive' | 'doubleScore';

type PortalSdk = {
  gameplayStart?: () => void;
  gameplayStop?: () => void;
  requestRewardedAd?: (type: RewardType) => Promise<boolean> | boolean;
};

function getPortal(): PortalSdk | undefined {
  const root = globalThis as typeof globalThis & { PokiSDK?: PortalSdk; CrazyGames?: { SDK?: PortalSdk } };
  return root.PokiSDK ?? root.CrazyGames?.SDK;
}

export function gameplayStart(): void {
  getPortal()?.gameplayStart?.();
}

export function gameplayStop(): void {
  getPortal()?.gameplayStop?.();
}

export async function requestRewardedAd(type: RewardType): Promise<boolean> {
  try {
    const request = getPortal()?.requestRewardedAd;
    return request ? await request(type) : false;
  } catch {
    return false;
  }
}
