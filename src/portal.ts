import { audio } from './audio';

export type RewardType = 'revive' | 'doubleScore';
type AdCallbacks = {
  adStarted?: () => void;
  adError?: (error?: unknown) => void;
  adFinished?: () => void;
  adBreakDone?: (result?: string) => void;
};
type PortalSdk = {
  gameLoadingStart?: () => void;
  gameLoadingFinished?: () => void;
  loadingStart?: () => void;
  loadingStop?: () => void;
  gameplayStart?: () => void;
  gameplayStop?: () => void;
  requestRewardedAd?: (type: RewardType, callbacks?: AdCallbacks) => Promise<boolean | void> | boolean | void;
  rewardedBreak?: (beforeAd?: () => void) => Promise<boolean>;
  commercialBreak?: (callbacks?: AdCallbacks) => Promise<boolean | void> | boolean | void;
  adBreak?: (options: Record<string, unknown>) => Promise<unknown>;
  ad?: { requestAd?: (type: 'rewarded' | 'midgame', callbacks?: AdCallbacks) => Promise<unknown> | void };
  bannerAdActive?: boolean;
  banner?: { isActive?: boolean };
};

const AD_SAFETY_TIMEOUT_MS = 60000;
const MOCK_AD_DELAY_MS = 400;

let loadingFinished = false;
let gameplayActive = false;
let activeAd = false;

function getPortal(): PortalSdk | undefined {
  const root = globalThis as typeof globalThis & { PokiSDK?: PortalSdk; CrazyGames?: { SDK?: PortalSdk } };
  return root.PokiSDK ?? root.CrazyGames?.SDK;
}

function getMockMode(): 'pass' | 'fail' | null {
  try {
    const search = globalThis.location?.search ?? '';
    const param = new URLSearchParams(search).get('portal');
    if (param === 'mock') return 'pass';
    if (param === 'mock-fail') return 'fail';
    return null;
  } catch {
    return null;
  }
}

export function isAdPlaying(): boolean {
  return activeAd;
}

export function hasBannerAd(): boolean {
  const sdk = getPortal();
  return sdk?.bannerAdActive === true || sdk?.banner?.isActive === true;
}

export function hasRewardedAd(): boolean {
  if (getMockMode() !== null) return true;
  const sdk = getPortal();
  return Boolean(sdk?.requestRewardedAd || sdk?.rewardedBreak || sdk?.ad?.requestAd);
}

function safelyCall(callback: (() => void) | undefined): void {
  try { callback?.(); } catch { /* Optional portal integration. */ }
}

function runWithSettledTimeout<T>(
  executor: (resolveOnce: (value: T) => void) => void | Promise<unknown>,
  fallback: T,
  timeoutMs = AD_SAFETY_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const resolveOnce = (value: T) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve(value);
    };
    timer = setTimeout(() => resolveOnce(fallback), timeoutMs);
    try {
      const maybePromise = executor(resolveOnce);
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
        (maybePromise as Promise<unknown>).catch(() => resolveOnce(fallback));
      }
    } catch {
      resolveOnce(fallback);
    }
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function loadingStart(): void {
  const sdk = getPortal();
  safelyCall(sdk?.gameLoadingStart ?? sdk?.loadingStart);
}

export function loadingStop(): void {
  if (loadingFinished) return;
  loadingFinished = true;
  const sdk = getPortal();
  safelyCall(sdk?.gameLoadingFinished ?? sdk?.loadingStop);
}

export function gameplayStart(): void {
  if (gameplayActive) return;
  gameplayActive = true;
  safelyCall(getPortal()?.gameplayStart);
}

export function gameplayStop(): void {
  if (!gameplayActive) return;
  gameplayActive = false;
  safelyCall(getPortal()?.gameplayStop);
}

export async function rewardedBreak(type: RewardType = 'doubleScore'): Promise<boolean> {
  if (activeAd) return false;
  const sdk = getPortal();
  const mockMode = getMockMode();
  if (!sdk?.requestRewardedAd && !sdk?.rewardedBreak && !sdk?.ad?.requestAd) {
    if (mockMode === null) return false;
    activeAd = true;
    gameplayStop();
    try {
      return await audio.withAd(async () => {
        await delay(MOCK_AD_DELAY_MS);
        return mockMode === 'pass';
      });
    } finally {
      activeAd = false;
    }
  }
  activeAd = true;
  gameplayStop();
  try {
    return await audio.withAd(async () => {
      try {
        return await runWithSettledTimeout<boolean>(async (resolveOnce) => {
          if (sdk.requestRewardedAd) {
            const result = await sdk.requestRewardedAd(type, {
              adStarted: () => { gameplayStop(); },
              adError: () => resolveOnce(false),
              adFinished: () => resolveOnce(true),
            });
            resolveOnce(result !== false);
            return;
          }
          if (sdk.rewardedBreak) {
            const result = await sdk.rewardedBreak(gameplayStop);
            resolveOnce(Boolean(result));
            return;
          }
          if (sdk.ad?.requestAd) {
            await sdk.ad.requestAd('rewarded', {
              adStarted: () => { gameplayStop(); },
              adError: () => resolveOnce(false),
              adFinished: () => resolveOnce(true),
            });
            return;
          }
          resolveOnce(false);
        }, false);
      } catch {
        return false;
      }
    });
  } finally {
    activeAd = false;
  }
}

export const requestRewardedAd = rewardedBreak;

export async function commercialBreak(): Promise<void> {
  if (activeAd) return;
  const sdk = getPortal();
  const mockMode = getMockMode();
  if (!sdk) {
    if (mockMode === null) return;
    activeAd = true;
    gameplayStop();
    try {
      await audio.withAd(async () => {
        await delay(MOCK_AD_DELAY_MS);
      });
    } finally {
      activeAd = false;
    }
    return;
  }
  activeAd = true;
  gameplayStop();
  try {
    await audio.withAd(async () => {
      try {
        await runWithSettledTimeout<void>(async (resolveOnce) => {
          if (sdk.commercialBreak) {
            await sdk.commercialBreak({
              adStarted: () => { gameplayStop(); },
              adError: () => resolveOnce(undefined),
              adFinished: () => resolveOnce(undefined),
            });
            resolveOnce(undefined);
            return;
          }
          if (sdk.ad?.requestAd) {
            await sdk.ad.requestAd('midgame', {
              adStarted: () => { gameplayStop(); },
              adError: () => resolveOnce(undefined),
              adFinished: () => resolveOnce(undefined),
            });
            return;
          }
          if (sdk.adBreak) {
            await sdk.adBreak({
              type: 'interstitial',
              name: 'retry',
              beforeAd: () => { gameplayStop(); },
              afterAd: () => resolveOnce(undefined),
              adBreakDone: () => resolveOnce(undefined),
            });
            resolveOnce(undefined);
            return;
          }
          resolveOnce(undefined);
        }, undefined);
      } catch { /* Continue the local game if the portal ad fails. */ }
    });
  } finally {
    activeAd = false;
  }
}
