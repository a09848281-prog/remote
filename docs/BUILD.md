# ビルド・テスト手順（開発版 v0.2.0-dev）

## 1. 自動ビルド（推奨）

main ブランチへ push すると GitHub Actions の **CI** が起動します。

- Node.js 22でWebプロトコルテスト（`npm test`）
- JDK 17 / Gradle 8.9でAndroid Debug APK（`:app:assembleDebug`）
- APKを `remote-debug-apk` Artifact に7日間保存

成功確認：
https://github.com/a09848281-prog/remote/actions

## 2. 手動Webテスト

Node.js 22以降をインストールし、リポジトリのルートで実行します。

```powershell
npm test
```

## 3. Android APKのローカルビルド

Android Studioで `android/` を開くか、JDK 17とGradle 8.9を準備して実行します。

```powershell
cd android
gradle :app:assembleDebug
```

出力先：
`android/app/build/outputs/apk/debug/app-debug.apk`

## 4. Pages公開用ビルド

GitHub Pages の Source を **GitHub Actions** に設定した後、Actions の **Deploy Web and Android APK to GitHub Pages** を実行します。WorkflowはAndroid APKをビルドし、`web/download/Remote-latest.apk` とSHA-256ファイルを生成して、Web/PWAと同時に公開します。

## 5. 現在の実装範囲

- Android MediaProjectionを使った画面取得とWebRTC VideoTrack
- Ably Pub/Subを使うペアリング/SDP/ICEシグナリング
- GASによるペア管理とAbly短期トークン
- WebRTC DataChannelを使うタッチ/スワイプ/ピンチ/文字/キー操作
- ブラウザ側の通信統計表示（映像受信バイト等）

## 6. 未検証・未完成の範囲

CI成功はコンパイル・自動テストの成功であり、実機動作の保証ではありません。実機の画面共有許可、タッチ座標、ネットワークごとのICE接続、画面回転、Androidの省電力制御、長時間の熱/電池、切断/再接続は実機試験が必要です。

双方向音声、月間通信量の永続化、複数ブラウザ同時接続と操作権管理、製品版署名は完成扱いにしません。現在のAPKはDebug署名版です。
