import type { AppStorage } from '../storage';
import type { StoredTokens } from '../types';

const SPOTIFY_AUTH_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';

export const SPOTIFY_SCOPES = [
  'user-read-playback-state',
  'user-read-currently-playing',
  'user-library-read',
  'user-library-modify',
] as const;

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateRandomString(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function createCodeChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

export function getRedirectUri(): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  return url.toString();
}

export class SpotifyAuthService {
  private readonly storage: AppStorage;
  private tokens: StoredTokens | null = null;
  private refreshInFlight: Promise<StoredTokens> | null = null;

  constructor(storage: AppStorage) {
    this.storage = storage;
  }

  async init(): Promise<StoredTokens | null> {
    this.tokens = await this.storage.loadTokens();
    return this.tokens;
  }

  isAuthenticated(): boolean {
    return this.tokens !== null;
  }

  async startLogin(clientId: string): Promise<void> {
    const trimmed = clientId.trim();
    if (!trimmed) {
      throw new Error('Spotify Client ID が未設定です。');
    }

    const redirectUri = getRedirectUri();
    if (new URL(redirectUri).hostname === 'localhost') {
      throw new Error(
        'Spotify は "localhost" の Redirect URI を許可していません。http://127.0.0.1:5173/ で開き直してください。',
      );
    }

    const verifier = generateRandomString(48);
    const state = generateRandomString(16);
    const challenge = await createCodeChallenge(verifier);
    await this.storage.savePkceSession(verifier, state);

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: trimmed,
      scope: SPOTIFY_SCOPES.join(' '),
      redirect_uri: redirectUri,
      state,
      code_challenge_method: 'S256',
      code_challenge: challenge,
    });

    window.location.assign(`${SPOTIFY_AUTH_URL}?${params.toString()}`);
  }

  async handleCallbackIfPresent(clientId: string): Promise<boolean> {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    const returnedState = url.searchParams.get('state');
    const error = url.searchParams.get('error');

    if (!code && !error) {
      return false;
    }

    // URLからクエリパラメータを除去
    const cleanUrl = getRedirectUri();
    window.history.replaceState({}, document.title, cleanUrl);

    if (error) {
      await this.storage.clearPkceSession();
      throw new Error(`Spotify 認証が拒否されました: ${error}`);
    }

    const pkce = await this.storage.loadPkceSession();
    await this.storage.clearPkceSession();

    if (!pkce || pkce.state !== returnedState) {
      throw new Error('認証セッションの検証（state）に失敗しました。再度ログインしてください。');
    }

    const trimmedClientId = clientId.trim();
    if (!trimmedClientId) {
      throw new Error('Spotify Client ID が見つかりません。');
    }

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: code!,
      redirect_uri: cleanUrl,
      client_id: trimmedClientId,
      code_verifier: pkce.verifier,
    });

    const response = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`トークン取得に失敗しました (${response.status}): ${text}`);
    }

    const json = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
      scope?: string;
    };

    const stored: StoredTokens = {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? '',
      expiresAt: Date.now() + json.expires_in * 1000,
      scope: json.scope ?? SPOTIFY_SCOPES.join(' '),
    };

    this.tokens = stored;
    await this.storage.saveTokens(stored);
    return true;
  }

  async getValidAccessToken(clientId: string, forceRefresh = false): Promise<string> {
    if (!this.tokens) {
      this.tokens = await this.storage.loadTokens();
    }
    if (!this.tokens) {
      throw new Error('Spotify に未ログインです。');
    }

    const expiresSoon = Date.now() >= this.tokens.expiresAt - 60_000;
    if (!forceRefresh && !expiresSoon) {
      return this.tokens.accessToken;
    }

    const refreshed = await this.refreshAccessToken(clientId);
    return refreshed.accessToken;
  }

  private async refreshAccessToken(clientId: string): Promise<StoredTokens> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }

    this.refreshInFlight = (async () => {
      if (!this.tokens?.refreshToken) {
        await this.logout();
        throw new Error('リフレッシュトークンがありません。再ログインしてください。');
      }

      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: this.tokens.refreshToken,
        client_id: clientId.trim(),
      });

      const response = await fetch(SPOTIFY_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });

      if (!response.ok) {
        if (response.status === 400 || response.status === 401) {
          await this.logout();
        }
        throw new Error(`トークン更新に失敗しました (${response.status})`);
      }

      const json = (await response.json()) as {
        access_token: string;
        refresh_token?: string;
        expires_in: number;
        scope?: string;
      };

      const updated: StoredTokens = {
        accessToken: json.access_token,
        refreshToken: json.refresh_token ?? this.tokens.refreshToken,
        expiresAt: Date.now() + json.expires_in * 1000,
        scope: json.scope ?? this.tokens.scope,
      };

      this.tokens = updated;
      await this.storage.saveTokens(updated);
      return updated;
    })();

    try {
      return await this.refreshInFlight;
    } finally {
      this.refreshInFlight = null;
    }
  }

  async logout(): Promise<void> {
    this.tokens = null;
    await this.storage.clearTokens();
    await this.storage.clearPkceSession();
  }
}
