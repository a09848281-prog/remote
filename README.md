# Remote — Android Web Remote Control

Android 端末を、本人が明示的に許可したセッションに限って、ブラウザから遠隔表示・操作するためのプロジェクトです。

> **開発初期段階です。** 現時点のリポジトリは設計・UI・プロトコルの土台です。まだ端末間接続、QRペアリング、遠隔タッチ、画面映像配信を完成品として提供していません。実機で検証していない機能を「動作済み」と扱いません。

## リポジトリ

- Android APK: `android/`
- Web/PWA: `web/`
- 仕様・設計: `docs/`
- セキュリティと接続の契約: `protocol/`

## 絶対条件

- Root不要。Android OSの権限・同意・保護を回避しない。
- 画面映像・音声・操作データは、接続成立後にWebRTC P2Pで送信する。
- TURN / SFU / VPS / 自前リレーを実装しない。直接接続に失敗した場合は失敗理由を表示し、リレーへフォールバックしない。
- シグナリングはメディア・操作通信と分離する。シグナリングサービスは未確定で、ブラウザへ秘密APIキーを埋め込まない。
- 録画・録音・スクリーンショット保存は実装しない。
- ペアリングはユーザーがAndroid側で確認する。登録解除・緊急切断を提供する。
- 既存リポジトリは変更しない。

## 技術方針（初期値）

| 領域 | 方針 |
|---|---|
| Android | Kotlin / Android SDK、min API 26、target API 35 |
| 画面取得 | MediaProjection。セッションごとのOS同意を必須にする |
| 操作 | AccessibilityServiceのdispatchGestureを、明示的なユーザー有効化後に限定して利用 |
| 映像・音声・操作 | WebRTC。操作チャンネルはDataChannel |
| ネットワーク | STUN + ICE + Trickle ICE。TURN候補を設定しない |
| Web | TypeScript導入前の小さなES module構成、PWA対応の基盤 |
| シグナリング | 未決定。抽象インターフェースを設け、サービス固有実装と分離 |
| 認証 | 短命・一回限りのQRトークン。長期秘密をQRに含めない |

この表は暫定値です。配布対象のAndroidバージョン、配布経路、シグナリングサービス、ブラウザ範囲を検証した後に固定します。

## 重要なAndroid制限

1. MediaProjectionは各セッションでユーザー同意が必要です。Android 14以降は投影トークンの再利用に制限があります。
2. AccessibilityServiceは、任意のアプリ内操作を完全に保証するAPIではありません。ジェスチャー、IME、保護画面、システムUIには制約があります。
3. ロック画面、セキュアウィンドウ、DRM等の保護コンテンツは取得・操作できない場合があります。
4. Android 14以降のForeground Serviceは用途別タイプ・権限・起動条件を満たす必要があります。
5. ブラウザの自動再接続だけで、停止済みAPKやユーザー操作が必要な権限を復旧させることはできません。

## ビルド

### Web
ローカルHTTPサーバーから `web/` を配信してください。HTTPSまたはlocalhostでないと、カメラ・マイク・Service Worker等のブラウザ機能に制約があります。

### Android
Android Studioで `android/` ディレクトリを開き、Gradle同期後にビルドします。GitHub ActionsのAndroidビルドが通るまではAPK完成とは扱いません。

## 機能ステータス

- [x] 初期仕様・設計監査ドキュメント
- [x] Web UIの土台と接続状態表示
- [ ] 認証付きシグナリング
- [ ] QRペアリングとブラウザ信頼登録
- [ ] WebRTC直接接続（実機ネットワーク試験）
- [ ] MediaProjection映像トラック
- [ ] AccessibilityService操作ブリッジ
- [ ] 日本語IME入力経路
- [ ] 双方向音声
- [ ] 月間通信量の永続化と上限処理
- [ ] Android実機での長時間・ネットワーク切替試験

詳細は [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)、[docs/BUG_AUDIT_20.md](docs/BUG_AUDIT_20.md)、[docs/SPEC.md](docs/SPEC.md) を参照してください。
