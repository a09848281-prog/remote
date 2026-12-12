# ビルド手順

## Web UI
1. Node.js 22以降を用意する。
2. リポジトリのルートで `npm test` を実行する。
3. HTTPSまたはlocalhostで `web/` を配信する。
4. 接続ボタンはシグナリング/QR認証の実装が完了するまで無効のまま。

## Android APK
1. Android Studioで `android/` を開く。
2. JDK 17を使用してGradle同期する。
3. `app > Tasks > build > assembleDebug` を実行する。
4. APKは `android/app/build/outputs/apk/debug/app-debug.apk` に生成される。
5. 実機インストール後、ユーザー補助の説明を読み、必要性を理解した場合だけAndroid設定から手動有効化する。

## 重要
この段階ではネットワーク機能が未実装のため、APKをインストールしてもWebから端末を接続・操作できません。CIでAndroidビルドが成功したことと、実機遠隔操作が完成したことを混同しないでください。
