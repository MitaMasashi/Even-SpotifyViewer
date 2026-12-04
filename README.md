# SpotifyViewer for Even G2

Even Realities G2 スマートグラス上で Spotify の再生中楽曲情報・同期歌詞（現在行＋前後1行）・シークバーを表示し、ジェスチャー操作でお気に入り登録／解除を行う Even Hub アプリケーションです。

詳細な仕様は [docs/functional_specification.md](./docs/functional_specification.md) を参照してください。

## 主な機能

- **再生中楽曲の表示**: 楽曲名・アーティスト名・お気に入り状態（`★` / `☆`）
- **同期歌詞の 3 行表示**: [LRCLIB](https://lrclib.net/) から同期歌詞（LRC）を取得し、現在行（高輝度＋枠線強調）と前後 1 行（低輝度）を表示
- **テキストシークバー**: 再生／一時停止状態、経過時間、進捗バー、曲長を表示（ローカルタイマー補間＋差分更新）
- **お気に入り登録／解除**: ダブルタップ（設定により長押し／シングルタップへ切替可）で Spotify ライブラリへ登録／解除
- **BYOK 対応**: スマホ側設定画面から任意の Spotify Client ID を入力して OAuth 2.0 (PKCE) 認証が可能

## 前提条件

- Node.js `>= 22.13.0`（`.node-version` 参照）
- Spotify Premium アカウント
- Even Realities G2（または PC 上の Even Hub シミュレータ）

## セットアップ

SDK・CLI・シミュレータはすべてプロジェクトローカル（`node_modules`）で管理しています。

```bash
npm ci
```

## Spotify アプリの設定

1. [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) でアプリを作成し、**Client ID** を取得します。
2. Redirect URI に起動時の URL（ローカル開発なら `http://127.0.0.1:5173/` 等）を登録します。
3. 任意で `.env.local` に初期 Client ID を設定できます（画面上から直接入力することも可能です）：
   ```env
   VITE_SPOTIFY_CLIENT_ID=your_spotify_client_id
   ```

## 開発・動作確認コマンド

```bash
# 開発サーバー起動 (http://127.0.0.1:5173/)
npm run dev

# Even G2 シミュレータ起動（別ターミナルで実行 / http://127.0.0.1:5173/ を開きます）
npm run sim

# ユニットテスト実行
npm run test

# 型チェック＋本番ビルド
npm run build

# Even Hub 向けパッケージ (.ehpk) 生成
npm run pack:ehpk
```
