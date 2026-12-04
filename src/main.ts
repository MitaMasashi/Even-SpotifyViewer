import './style.css';
import {
  waitForEvenAppBridge,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import { SpotifyViewerController } from './controller';
import { G2DisplayRenderer, matchesFavoriteGesture } from './display/g2Renderer';
import { LrcLibClient } from './lyrics/lrclib';
import { SpotifyApiClient } from './spotify/api';
import { getRedirectUri, SpotifyAuthService } from './spotify/auth';
import { AppStorage } from './storage';
import type { AppSettings, DisplaySnapshot, FavoriteGesture } from './types';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Element #${id} not found`);
  }
  return el as T;
}

function updatePreview(snapshot: DisplaySnapshot): void {
  byId<HTMLDivElement>('pv-header').textContent = snapshot.header;
  byId<HTMLDivElement>('pv-prev').textContent = snapshot.lyricPrev;
  byId<HTMLDivElement>('pv-curr').textContent = snapshot.lyricCurrent;
  byId<HTMLDivElement>('pv-next').textContent = snapshot.lyricNext;
  byId<HTMLSpanElement>('pv-seek-time').textContent = snapshot.seekTime;
  byId<HTMLSpanElement>('pv-seek-bar').textContent = snapshot.seekBar;
  byId<HTMLSpanElement>('pv-seek-dur').textContent = snapshot.seekDuration;
}

function setStatus(message: string): void {
  byId<HTMLDivElement>('status-line').textContent = message;
}

function updateAuthButtons(isLoggedIn: boolean): void {
  const loginBtn = byId<HTMLButtonElement>('btn-login');
  const logoutBtn = byId<HTMLButtonElement>('btn-logout');
  loginBtn.textContent = isLoggedIn ? 'Spotify を再認証' : 'Spotify にログイン';
  logoutBtn.disabled = !isLoggedIn;
}

async function tryConnectBridge(timeoutMs = 2_000): Promise<EvenAppBridge | null> {
  try {
    return await Promise.race([
      waitForEvenAppBridge(),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
    ]);
  } catch {
    return null;
  }
}

async function bootstrap(): Promise<void> {
  const bridgeBadge = byId<HTMLSpanElement>('bridge-badge');
  const clientIdInput = byId<HTMLInputElement>('input-client-id');
  const gestureSelect = byId<HTMLSelectElement>('select-gesture');
  const redirectUriText = byId<HTMLElement>('redirect-uri-text');

  redirectUriText.textContent = getRedirectUri();

  const storage = new AppStorage();
  const bridge = await tryConnectBridge();
  if (bridge) {
    storage.setBridge(bridge);
    const device = await bridge.getDeviceInfo().catch(() => null);
    bridgeBadge.textContent = `G2 接続済 (${device?.model ?? 'Even'})`;
    bridgeBadge.classList.add('connected');
  } else {
    bridgeBadge.textContent = 'ブラウザ単体モード';
  }

  let settings: AppSettings = await storage.loadSettings();
  clientIdInput.value = settings.spotifyClientId;
  gestureSelect.value = settings.favoriteGesture;

  const auth = new SpotifyAuthService(storage);
  await auth.init();

  // OAuth コールバック処理
  try {
    const handled = await auth.handleCallbackIfPresent(settings.spotifyClientId);
    if (handled) {
      setStatus('Spotify ログインが完了しました。');
    }
  } catch (error) {
    setStatus(`認証エラー: ${String(error)}`);
  }

  updateAuthButtons(auth.isAuthenticated());

  const spotifyApi = new SpotifyApiClient(auth, () => settings.spotifyClientId);
  const lrclib = new LrcLibClient();
  const controller = new SpotifyViewerController(auth, spotifyApi, lrclib, settings, {
    onSnapshot: updatePreview,
    onStatusMessage: setStatus,
  });

  if (bridge) {
    const renderer = new G2DisplayRenderer(bridge);
    const ok = await renderer.initialize(controller.buildCurrentSnapshot());
    if (ok) {
      controller.setRenderer(renderer);
    } else {
      setStatus('G2 画面初期化に失敗しました。');
    }

    bridge.onEvenHubEvent((event) => {
      if (matchesFavoriteGesture(event, settings.favoriteGesture)) {
        void controller.toggleFavorite();
      }
    });
  }

  // UI イベント配線
  byId<HTMLButtonElement>('btn-save-settings').addEventListener('click', async () => {
    settings = {
      spotifyClientId: clientIdInput.value.trim(),
      favoriteGesture: gestureSelect.value as FavoriteGesture,
    };
    await storage.saveSettings(settings);
    controller.updateSettings(settings);
    setStatus('設定を保存しました。');
  });

  byId<HTMLButtonElement>('btn-login').addEventListener('click', async () => {
    settings = {
      spotifyClientId: clientIdInput.value.trim(),
      favoriteGesture: gestureSelect.value as FavoriteGesture,
    };
    await storage.saveSettings(settings);
    controller.updateSettings(settings);
    try {
      await auth.startLogin(settings.spotifyClientId);
    } catch (error) {
      setStatus(`ログイン開始エラー: ${String(error)}`);
    }
  });

  byId<HTMLButtonElement>('btn-logout').addEventListener('click', async () => {
    await auth.logout();
    updateAuthButtons(false);
    setStatus('ログアウトしました。');
    await controller.refreshNow();
  });

  byId<HTMLButtonElement>('btn-test-fav').addEventListener('click', () => {
    void controller.toggleFavorite();
  });

  byId<HTMLButtonElement>('btn-refresh').addEventListener('click', () => {
    void controller.refreshNow();
  });

  controller.start();
}

void bootstrap();
