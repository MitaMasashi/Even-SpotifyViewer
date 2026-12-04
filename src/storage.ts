import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import type { AppSettings, StoredTokens } from './types';

const STORAGE_KEYS = {
  settings: 'spotify_viewer_settings_v1',
  tokens: 'spotify_viewer_tokens_v1',
  pkceVerifier: 'spotify_viewer_pkce_verifier',
  pkceState: 'spotify_viewer_pkce_state',
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  spotifyClientId: import.meta.env.VITE_SPOTIFY_CLIENT_ID ?? '',
  favoriteGesture: 'double_click',
};

export class AppStorage {
  private bridge: EvenAppBridge | null = null;

  setBridge(bridge: EvenAppBridge | null): void {
    this.bridge = bridge;
  }

  async getItem(key: string): Promise<string | null> {
    if (this.bridge) {
      try {
        const value = await this.bridge.getLocalStorage(key);
        if (value) {
          return value;
        }
      } catch {
        // Fallback to window.localStorage
      }
    }
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  async setItem(key: string, value: string): Promise<void> {
    if (this.bridge) {
      try {
        await this.bridge.setLocalStorage(key, value);
      } catch {
        // Fallback to window.localStorage
      }
    }
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore storage quota errors in restricted environments
    }
  }

  async removeItem(key: string): Promise<void> {
    if (this.bridge) {
      try {
        await this.bridge.setLocalStorage(key, '');
      } catch {
        // Fallback to window.localStorage
      }
    }
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }

  async loadSettings(): Promise<AppSettings> {
    const raw = await this.getItem(STORAGE_KEYS.settings);
    if (!raw) {
      return { ...DEFAULT_SETTINGS };
    }
    try {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        spotifyClientId: parsed.spotifyClientId ?? DEFAULT_SETTINGS.spotifyClientId,
        favoriteGesture:
          parsed.favoriteGesture === 'long_press' ||
          parsed.favoriteGesture === 'click' ||
          parsed.favoriteGesture === 'double_click'
            ? parsed.favoriteGesture
            : DEFAULT_SETTINGS.favoriteGesture,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    await this.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
  }

  async loadTokens(): Promise<StoredTokens | null> {
    const raw = await this.getItem(STORAGE_KEYS.tokens);
    if (!raw) {
      return null;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<StoredTokens>;
      if (parsed.accessToken && parsed.refreshToken && typeof parsed.expiresAt === 'number') {
        return {
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          expiresAt: parsed.expiresAt,
          scope: parsed.scope ?? '',
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  async saveTokens(tokens: StoredTokens): Promise<void> {
    await this.setItem(STORAGE_KEYS.tokens, JSON.stringify(tokens));
  }

  async clearTokens(): Promise<void> {
    await this.removeItem(STORAGE_KEYS.tokens);
  }

  async savePkceSession(verifier: string, state: string): Promise<void> {
    await Promise.all([
      this.setItem(STORAGE_KEYS.pkceVerifier, verifier),
      this.setItem(STORAGE_KEYS.pkceState, state),
    ]);
  }

  async loadPkceSession(): Promise<{ verifier: string; state: string } | null> {
    const [verifier, state] = await Promise.all([
      this.getItem(STORAGE_KEYS.pkceVerifier),
      this.getItem(STORAGE_KEYS.pkceState),
    ]);
    if (!verifier || !state) {
      return null;
    }
    return { verifier, state };
  }

  async clearPkceSession(): Promise<void> {
    await Promise.all([
      this.removeItem(STORAGE_KEYS.pkceVerifier),
      this.removeItem(STORAGE_KEYS.pkceState),
    ]);
  }
}
