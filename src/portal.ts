import { audio } from './audio';

export type RewardType = 'revive' | 'doubleScore';
type AdCallbacks = { adStarted?: () => void; adFinished?: () => void; adBreakDone?: (result?: string) => void };
type PortalSdk = {
  gameplayStart?: () => void; gameplayStop?: () => void;
  requestRewardedAd?: (type: RewardType, callbacks?: AdCallbacks) => Promise<boolean | void> | boolean | void;
  rewardedBreak?: (beforeAd?: () => void) => Promise<boolean>;
  commercialBreak?: (callbacks?: AdCallbacks) => Promise<boolean | void> | boolean | void;
  adBreak?: (options: Record<string, unknown>) => Promise<unknown>;
  ad?: { requestAd?: (type: 'rewarded' | 'midgame') => Promise<unknown> };
  bannerAdActive?: boolean;
  banner?: { isActive?: boolean };
};
function getPortal(): PortalSdk | undefined {
  const root = globalThis as typeof globalThis & { PokiSDK?: PortalSdk; CrazyGames?: { SDK?: PortalSdk } };
  return root.PokiSDK ?? root.CrazyGames?.SDK;
}
export function hasExternalBannerAd(): boolean {
  const sdk = getPortal();
  return sdk?.bannerAdActive === true || sdk?.banner?.isActive === true;
}
function safelyCall(callback: (() => void) | undefined): void { try { callback?.(); } catch { /* Optional portal integration. */ } }
async function withSdkTimeout<T>(operation: () => Promise<T> | T, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), 1200); }),
    ]);
  } catch { return fallback; }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
export function gameplayStart(): void { safelyCall(getPortal()?.gameplayStart); }
export function gameplayStop(): void { safelyCall(getPortal()?.gameplayStop); }
export async function requestRewardedAd(type: RewardType): Promise<boolean> {
  const sdk = getPortal();
  if (!sdk?.requestRewardedAd && !sdk?.rewardedBreak && !sdk?.ad?.requestAd) return true;
  return audio.withAd(async () => {
    try {
      return await withSdkTimeout(async () => {
        if (sdk.requestRewardedAd) return (await sdk.requestRewardedAd(type, { adStarted: gameplayStop, adFinished: gameplayStart })) !== false;
        if (sdk.rewardedBreak) return await sdk.rewardedBreak(gameplayStop);
        await sdk.ad?.requestAd?.('rewarded'); return true;
      }, false);
    }
    catch { return false; }
  });
}
export async function commercialBreak(): Promise<void> {
  const sdk = getPortal();
  if (!sdk) return;
  await audio.withAd(async () => {
    try {
      await withSdkTimeout(async () => {
        if (sdk.commercialBreak) await sdk.commercialBreak({ adStarted: gameplayStop, adFinished: gameplayStart });
        else if (sdk.ad?.requestAd) await sdk.ad.requestAd('midgame');
        else if (sdk.adBreak) await sdk.adBreak({ type: 'interstitial', name: 'retry', beforeAd: gameplayStop, afterAd: gameplayStart });
      }, undefined);
    } catch { /* Continue the local game if the portal ad fails. */ }
  });
}
