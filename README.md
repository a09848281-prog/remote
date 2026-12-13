# Remote — Android Web Remote Control

Android端末の画面をWebRTC直接P2Pでブラウザへ配信し、DataChannelでタッチ操作を返す開発プロジェクトです。

## Download
GitHub Pagesで公開されたAPK（初回Pages設定後）：
- Direct APK: https://a09848281-prog.github.io/remote/download/Remote-latest.apk
- SHA-256: https://a09848281-prog.github.io/remote/download/Remote-latest.apk.sha256
- Web/PWA: https://a09848281-prog.github.io/remote/

## Components
- Android: Kotlin / MediaProjection / WebRTC
- Browser: JavaScript ES modules / PWA
- Signaling: Ably Pub/Sub
- Authentication and pairing: Google Apps Script
- Hosting and CI: GitHub Pages / GitHub Actions
- Media and control: direct WebRTC P2P / DataChannel

## Quick setup
1. AblyでPub/Subアプリと `remote:*` のpublish/subscribeのみのAPI Keyを作成。
2. `gas/Code.gs` をGASに貼り、Script Propertiesに `ABLY_API_KEY` を保存。
3. GASをWebアプリとしてデプロイ（実行者: 自分、アクセス: 全員）。
4. GitHub Settings → Pages → Source: GitHub Actions。
5. Actionsの公開Workflowが成功したらAPKのURLからダウンロード。
6. AndroidではPages URLだけ設定し、GAS URLはGitHubに登録済みの値を自動使用。QRコードからペアリング。

詳細は [docs/SETUP.md](docs/SETUP.md) を参照してください。

## Safety and transport constraints
- Android側で画面共有のOS同意が必要です。
- Remote gesture controlはユーザー補助設定で手動有効化が必要です。
- TURN / SFU / VPS / media relayは使いません。直接接続が成立しないネットワークでは接続できません。
- AblyはペアリングとSDP/ICEシグナリング用です。映像・音声・操作はAblyを通りません。
- 録画・録音・スクリーンショット保存をしません。

## Development status
CI compile success is not the same as verified real-device connectivity. Validate Android media projection, touch behavior, ICE traversal and stability on real devices and different networks before treating it as a production release.
