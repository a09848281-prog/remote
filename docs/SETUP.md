# Remote v0.2 セットアップ手順

このリポジトリはAndroid側の画面共有許可を必要とし、ブラウザの要求だけで共有を開始しません。

## 全体の順番
1. Ably Pub/Subを作成しAPI Keyを用意
2. GAS認証APIをデプロイ
3. GitHub Pagesを公開
4. GitHub ActionsでAPKをビルド
5. AndroidにインストールしてGAS/Web URLを登録
6. QRを読み取り、Web側から接続要求
7. Android側で画面共有を明示的に許可

## 1. Ably
1. Ably Dashboardでアプリを作成。
2. Pub/Subを選択。
3. API Keysでキーを作成。
4. remote:* のpublish/subscribeだけを許可。
5. API Key全文を控えます。Android APKやWebへ埋め込まないでください。
6. gas/SETUP.md に従ってGASへ登録します。

## 2. GAS
1. https://script.google.com/ で新規プロジェクトを作成。
2. gas/Code.gs を貼り付けます。
3. Script Propertiesに ABLY_API_KEY を登録。
4. Webアプリとしてデプロイ。実行ユーザー「自分」、アクセス「全員」。
5. /exec で終わるURLをAndroidアプリへ設定します。
6. GAS_EXEC_URL?op=health が ok:true を返すことを確認します。

## 3. GitHub Pages
1. GitHubで a09848281-prog/remote を開きます。
2. Settings → Pages。
3. SourceをGitHub Actionsにします。
4. Pages用Actionsが成功したら、URLは https://a09848281-prog.github.io/remote/ です。

## 4. APK
1. GitHubのActionsを開き、最新のCI実行を開きます。
2. android-debug-build が成功していることを確認。
3. Artifactsの remote-debug-apk をダウンロードしてZIPを展開。
4. app-debug.apk をAndroidへ転送してインストールします。
5. Android Studioを使う場合は android/ を開き、JDK 17で同期し、app:assembleDebug を実行します。

## 5. Android初回設定
1. Remoteを起動。
2. GAS URLに /exec のURLを入力。
3. Web URLにGitHub Pages URLを入力。
4. 「接続待機を開始・QR表示」を押す。
5. Foreground Service通知が出ることを確認。
6. 表示されたQRコードを、接続側PC/iPad/スマートフォンの標準カメラで読み取ります。
7. ブラウザにRemoteが開いたら、接続要求をAndroidが受信します。
8. Androidに戻り「画面共有を許可して接続」を押します。
9. Androidの画面共有ダイアログを確認し、明示的に開始します。

## 6. タッチとキーボード
- Web画面のタップ・ドラッグはAndroidへのタップ・スワイプとして送信します。
- 2本指ピンチはユーザー補助サービスの複数ストロークとして送ります。アプリ/OSによって再現できない場合があります。
- タッチ操作を使う場合はAndroidの「設定 → ユーザー補助」でRemote gesture controlを手動で有効にします。
- キーボード入力を使う場合はAndroidの「設定 → システム → キーボード」等からRemote keyboardを有効化し、現在のIMEとして選択します。
- 日本語IMEの候補ウィンドウ、予測変換、アプリ固有の入力画面は端末とアプリに依存します。

## 7. 直接P2Pネットワークの制限
- Ablyはペアリング・SDP/ICEシグナリングのみ。
- 画面映像はWebRTCの直接P2P。
- STUNのみ。TURN/SFU/VPS/自前リレーは使用しません。
- UDP遮断、対称型NAT、一部の企業/学校/ホテルWi-Fiでは接続できない場合があります。
- 直接接続に失敗しても中継へ切り替えません。
- VPNやWi-Fi/モバイル切替後は、Android側から画面共有を再開始する必要がある場合があります。

## 8. リアルタイム性能の設定
まず720p/30fps相当で動作確認します。端末温度・電池・回線帯域を見ながら、必要に応じて解像度を下げます。60fpsや1080pは端末のHWエンコーダ、ブラウザのデコーダ、ネットワーク帯域に依存します。

## 9. トラブルシューティング
| 症状 | 確認内容 |
|---|---|
| QRが開かない | GitHub Pages URL、QRの2分有効期限 |
| 認証エラー | GAS /exec URL、ABLY_API_KEY、Ably capability |
| 接続要求がAndroidに来ない | Foreground通知、ネットワーク接続、Ablyチャンネル権限 |
| 画面が黒い | MediaProjection同意、Android画面共有インジケーター、FLAG_SECURE |
| タッチが動かない | Remote gesture controlが手動で有効か |
| 文字が入力されない | Remote keyboardが有効で現在のIMEに選択されているか |
| ICE failed | UDP/NAT制限。TURN禁止のためその回線では接続不可の場合あり |

## 現時点の未実装
この開発段階では、双方向音声、月間通信量の永続化と上限停止、複数ブラウザの同時閲覧/操作権移譲、バックグラウンド再接続の完全自動化は未完成です。ビルド成功と実機での通信成功は別々に確認します。
