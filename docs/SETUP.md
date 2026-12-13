# Remote — セットアップ手順（日本語）

この文書は、Ably / Google Apps Script / GitHub Pages / Android APKを初めて設定する順番に並べています。

## 最初に確認するもの

- GitHubアカウントとリポジトリ `a09848281-prog/remote`
- Ablyアカウント
- Googleアカウント
- Android端末（Android 8.0以降）
- 接続操作用のPC / iPad / 別スマートフォン

このプロジェクトは画面共有を開始するときAndroid OSの許可を求めます。Androidの画面共有確認を遠隔から回避する機能ではありません。

## 1. Ablyのセットアップ

### 1-1. アプリ作成
1. [Ably Dashboard](https://ably.com/accounts) を開きます。
2. アプリを新規作成します。
3. 製品選択で **Pub/Sub** を選びます。
4. アプリのダッシュボードを開きます。

### 1-2. API Key作成
1. 左メニューの **API Keys** を開きます。
2. **Create New API Key** を選びます。
3. 名前は `Remote-GAS-Broker` など、用途が分かる名前にします。
4. Capabilityを次のように制限します。

| 項目 | 設定 |
|---|---|
| Resource | `remote:*` |
| Publish | ON |
| Subscribe to messages | ON (`message-subscribe`) |
| Presence | OFF |
| History | OFF |
| Push Admin | OFF |
| その他 | OFF |

5. キーを作成して、キー全文をコピーします。

キーの形式は概ね `アプリID.キーID:シークレット` です。**シークレット部分をGitHub、HTML、APK、チャットへ貼り付けないでください。** このキーは後のGASスクリプトプロパティだけに保存します。

### 1-3. Ablyについて
- AblyはペアリングとWebRTCの接続情報（Offer / Answer / ICE候補）の交換に使います。
- 映像・音声・タッチ操作はAblyに送りません。
- Ably SDKはWeb側でPub/Sub Device SDK、Android側でPub/Sub Device SDKを使用します。
- 月間アクティブユーザー料金のアカウントでは、各Device接続にclientIdが必要です。現在は端末ごとに固定clientIdを与える実装です。<https://ably.com/docs/pub-sub/api/javascript/realtime/realtime-client>

## 2. Google Apps Script（GAS）のセットアップ

### 2-1. プロジェクト作成
1. [Google Apps Script](https://script.google.com/) を開きます。
2. **新しいプロジェクト**を押します。
3. プロジェクト名を `Remote Pairing API` にします。
4. 最初からある `コード.gs` の内容を消します。
5. GitHubリポジトリ内の `gas/Code.gs` を開き、全文を貼り付けます。

### 2-2. Ably API Keyを安全に登録
1. GAS画面左側の歯車アイコン **プロジェクトの設定** を開きます。
2. **スクリプト プロパティ**までスクロールします。
3. **スクリプト プロパティを追加**を押します。
4. 次の1項目を追加します。

| プロパティ | 値 |
|---|---|
| `ABLY_API_KEY` | AblyでコピーしたAPI Key全文 |

5. 保存します。

**API KeyをCode.gsに直接書かないでください。**

### 2-3. GASをWebアプリとしてデプロイ
1. 右上の **デプロイ** → **新しいデプロイ**。
2. 種類の歯車から **ウェブアプリ**を選択。
3. 説明は `Remote Auth API v1` とします。
4. 実行ユーザーは **自分**。
5. アクセスできるユーザーは **全員**。
6. **デプロイ**を押します。
7. Googleの権限確認画面が出た場合は、内容を確認して承認します。
8. 表示されたWebアプリURLをコピーします。URL末尾が `/exec` であることを確認します。GitHubの `android/.../RemoteApi.kt` と `web/config.js` に登録するため、以後アプリへの手入力は不要です。

### 2-4. GASの動作確認
ブラウザで次を開きます。

```text
GAS_WEB_APP_URL?op=health
```

成功すると次のようなJSONが表示されます。

```json
{"ok":true,"service":"Remote Pairing API","version":"1.1.0","tokenCapabilities":["publish","message-subscribe"]}
```

`ok:true` にならない場合は、ABLY_API_KEYの登録、Webアプリの公開設定、URL末尾の `/exec` を確認します。

### 2-5. GAS更新時
Code.gsを修正しただけでは公開中のWebアプリに反映されない場合があります。

1. **デプロイ** → **デプロイを管理**。
2. 既存デプロイの鉛筆アイコン。
3. バージョンを **新バージョン**にする。
4. **デプロイ**。
5. 同じ `/exec` URLで再度healthを確認します。



### 現在使用するGAS URL

Web版とAndroid版の両方に登録するURL（2026-12-13更新）：

`https://script.google.com/macros/s/AKfycbwnJVDglFpsh0UezC0la0VcqoR1xNTYujYsY-jX9r36orvIgxp4uhY_Vg3TU5s1hH-rsA/exec`

URLを変更した場合は、Web/PWAの再公開とAndroid APKの再ビルド・再インストールが必要です。

## 3. GitHubとGitHub Pagesのセットアップ

### 3-1. リポジトリ
使うリポジトリは次です。

`https://github.com/a09848281-prog/remote`

1. GitHubでリポジトリを開きます。
2. **Settings** → **Actions** → **General**。
3. Actionsが無効になっている場合は、許可する設定にします。
4. Workflowが `main` ブランチで実行できるようにします。

### 3-2. GitHub Pages
1. リポジトリの **Settings** → **Pages** を開きます。
2. **Build and deployment** の Source は **GitHub Actions** を選びます。
3. 保存します。

このリポジトリにはPages用Workflowがあります。ただしGitHub Actionsの実行トークンからPagesサイト自体を新規作成する権限は付与されていないため、初回だけこの画面で本人が手動設定してください。

### 3-3. APKの自動ビルド

GitHub ActionsはAPKをビルドし、`remote-debug-apk` というArtifactに保存します。Artifactは一時配布用で、現行Workflowでは7日間保存されます。GitHub Actionsの該当実行を開き、ArtifactsからZIPをダウンロードできます。

恒久的な直接ダウンロードURLはGitHub Pagesを有効化した後に利用できます。

### 3-4. 自動ビルドとPages公開

mainへpushするとCIがWebテストとAndroid APKのコンパイルを行います。WebまたはAndroidのファイルを変更したpushではPages公開Workflowも起動します。初回は3-2のPages有効化が必要です。必要なときはActionsタブから **Deploy Web and Android APK to GitHub Pages** を手動実行できます。

確認場所：
`https://github.com/a09848281-prog/remote/actions`

CIとPages公開は別々のWorkflowです。CIが緑でもPages公開が失敗することがあります。Pages Workflowが緑になった後、Web/PWAとAPKが公開されます。公開後のAPKはActionsの7日Artifactではなく、Pagesに配置した直接URLから取得できます。

### 3-5. 公開URL
公開が成功した後のWeb URL：

`https://a09848281-prog.github.io/remote/`

Pages上のAPKミラー：

`https://a09848281-prog.github.io/remote/download/Remote-latest.apk`

APKのSHA-256チェックサム：

`https://a09848281-prog.github.io/remote/download/Remote-latest.apk.sha256`

恒久的なAPKダウンロードURLはこのPages URLです。

GitHub Pagesの初回有効化や公開反映には、リポジトリ設定とGitHubの処理時間が必要です。公開Workflowが失敗した場合はActionsのDeploy Web and Android APK to GitHub Pagesを開き、最初のエラーを確認してください。


### 3-6. GAS URLの登録場所
GAS WebアプリURLは `android/app/src/main/java/jp/remote/control/RemoteApi.kt` の `DEFAULT_API_URL` と `web/config.js` の `GAS_API_URL` に登録します。URLは公開情報として扱い、Ably API Keyなどの秘密情報は絶対にGitへ入れません。URLを変更した場合は両方を同じ値にして再ビルド・再公開してください。

## 3-7. PCでGitを使う場合（任意）

リポジトリ自体はすでに作成済みで、初期コードも `main` に登録されています。GitをPCから使わない場合、この項目は飛ばして構いません。

### 初回
WindowsのPowerShellで実行します。

```powershell
git clone https://github.com/a09848281-prog/remote.git
cd remote
git switch main
```

### 変更をGitHubへ送る
```powershell
git status
git add .
git commit -m "update remote"
git push origin main
```

GitHubへpushするとActionsが自動でテスト・APKビルド・Pages公開を行います。

### GitHubで直接編集する場合
1. リポジトリの対象ファイルを開く。
2. 鉛筆アイコンで編集する。
3. Commit changesで `main` に保存する。
4. Actionsで新しい実行を確認する。

GitHub ActionsのAPKはデバッグ署名版です。配布先を広げる場合は、後から署名鍵を安全に保管し、Release用の署名APK/AABを作る工程を追加してください。

## 4. Android APKのインストール

### 4-1. Pages公開前にAPKを取得する方法

GitHub Pagesをまだ有効にしていない場合は、GitHub Actionsの一時Artifactから取得します。

1. [GitHub Actions](https://github.com/a09848281-prog/remote/actions) を開きます。
2. 最新の **CI** 実行を選び、Conclusionが **success** であることを確認します。
3. 実行画面の **Artifacts** にある `remote-debug-apk` を押してZIPをダウンロードします。
4. ZIPを展開し、`app-debug.apk` をAndroid端末へ移します。
5. Artifactは現在7日間で期限切れになります。恒久リンクではありません。

### 4-2. Pages公開後に直接取得する方法

Pagesを有効化し、Deploy Workflowが成功した後は次のリンクを使えます。

`https://a09848281-prog.github.io/remote/download/Remote-latest.apk`

このURLはPages公開が成功するまでは利用できません。GitHub Releasesは現在の配布方法として使っていません。

### 4-3. インストール

1. Android端末でAPKを開きます。
2. 「この提供元のアプリを許可」が表示された場合、インストールに使うブラウザ/ファイルアプリだけに許可します。
3. インストールを完了し、Remoteを起動します。
4. インストール後は、不要なら「不明なアプリのインストール」許可をOFFに戻してください。

Play Protect等の警告が出た場合は、提供元とAPKのSHA-256を確認してください。出所を確認できないAPKをインストールしないでください。

## 5. Androidで接続待機を開始

1. Remoteを起動します。
2. GAS URLはGitHubに登録済みなので入力不要です。
3. URL入力欄はありません。公式Web URLとGAS URLはアプリに組み込み済みです。
4. **接続待機を開始・QR表示**を押します。
5. 通知欄にRemoteの待機通知が出ていることを確認します。
6. 画面にQRコードが表示されます。接続側のカメラで読み取ると、サイトが開いてペアリング・接続処理を自動で開始します。サイト側にもGAS URLの入力はありません。

## 6. PC / iPad / 別スマートフォンから接続

1. 接続側で [Remote Web](https://a09848281-prog.github.io/remote/) を開きます。
2. 接続カードの **QRコードを読み取ってペアリング** を押します。
3. ブラウザのカメラ使用を許可します。
4. Androidに表示されたQRコードをカメラに映します。QRを認識するとブラウザ登録と接続要求が自動で始まります。
5. Android側に接続要求が届いたことを確認します。
6. Androidへ戻り、**画面共有を許可して接続**を押します。
7. Android OSの画面共有確認ダイアログを確認し、許可します。
8. Web画面にAndroidの画面が表示されることを確認します。

従来どおり、iPad/iPhone/Androidなどの標準カメラでQRを読み取り、開いたWebページからペアリングする方法も引き続き使用できます。

タッチ操作にはAndroidの「設定 → ユーザー補助」からRemote gesture controlを手動で有効にします。文字入力にはAndroidの入力方法の設定でRemote keyboardを有効にして、使用するIMEとして選択します。

## 7. 通信方式と制限

- 映像：WebRTC VideoTrack（Android MediaProjection画面キャプチャ）
- 操作：WebRTC DataChannel
- 接続情報：Ably Pub/Sub
- 認証：GAS + Ably短期トークン
- P2P：STUN / ICE
- TURN / SFU / VPS / 自前リレー：使用しません

UDPが遮断されたネットワーク、対称型NAT、企業・学校・ホテル等の一部Wi-Fiでは直接接続できないことがあります。中継への自動切り替えはしません。

画面共有はAndroid OSの権限で管理されます。ロック画面、DRM、FLAG_SECUREを付けたアプリ画面など、OSやアプリが保護する情報は取得できない場合があります。

## Ably通信のCSP許可

WebページのContent-Security-Policyでは、Ablyの通常接続先だけでなく、次の接続確認・予備接続先も許可してください。

- `script-src`: `https://internet-up.ably-realtime.com`
- `connect-src`: `https://internet-up.ably-realtime.com`
- `connect-src`: `https://*.ably-realtime.com` と `wss://*.ably-realtime.com`
- 互換用として `https://*.ably.io` と `wss://*.ably.io` も許可します。

これらを遮断すると、Ably SDKがネットワーク到達性を誤判定したり、予備接続先へ切り替えられなくなることがあります。現在の `web/index.html` のCSPには上記を追加済みです。

## 8. トラブルシューティング

| 症状 | 確認 |
|---|---|
| APKリンクが404 | Pages Workflowが成功したか、Pages SourceがGitHub Actionsか |
| Pagesのconfigure stepがNot Found | Settings → PagesでGitHub Actionsを選択 |
| QRを開けない | GitHub Pagesの公開、QR有効期限、URL |
| GAS healthが失敗 | /exec URL、公開設定、ABLY_API_KEY Script Property |
| Ably auth failure | API KeyのResource `remote:*` に `publish` と `message-subscribe` があるか確認 |
| Androidへ接続要求が来ない | 待機通知、ネットワーク、Ablyのチャンネル権限 |
| 画面が出ない | Androidの画面共有同意、Foreground通知 |
| タッチが効かない | Remote gesture controlの有効化 |
| 文字が入力されない | Remote keyboardの有効化とIME選択 |
| ICE failed | UDP/NAT制限。TURNを使用しないため接続できない場合あり |

## 9. 現在の開発版について

CIのAndroidコンパイルとWebプロトコルテストが成功していることは確認対象ですが、実機でのP2P接続成功、画面の滑らかさ、長時間安定性、ネットワーク切替後の復旧は別途実機試験が必要です。双方向音声、月間通信量の永続化と上限管理、複数ブラウザの同時接続管理はまだ完成扱いにしません。
