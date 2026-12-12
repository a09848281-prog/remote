# Google Apps Script 認証API セットアップ

このAPIはペアリング情報の管理とAblyの短期トークン発行だけを担当します。映像・音声・タッチ・キーボードのデータは中継しません。

## 1. Ably API Key
1. Ably Dashboardで新規アプリを作ります。
2. Pub/Subを選び、API Keysを開きます。
3. キーを作成します。
4. remote:* に対する publish と subscribe だけを許可します。
5. API Key全文を控えます。Web/Androidのソースコードへは貼り付けません。

## 2. GASプロジェクト
1. https://script.google.com/ を開き、新しいプロジェクトを作ります。
2. Code.gsの初期コードをすべて消し、このフォルダのCode.gsを貼り付けます。
3. 左の「プロジェクトの設定」→「スクリプト プロパティ」を開きます。
4. 次の1項目を追加します。

| 名前 | 値 |
|---|---|
| ABLY_API_KEY | Ably API Key全文 |

5. 保存します。

## 3. Webアプリとして公開
1. 右上の「デプロイ」→「新しいデプロイ」。
2. 種類「ウェブアプリ」を選びます。
3. 実行ユーザーは「自分」。
4. アクセスできるユーザーは「全員」。
5. デプロイし、Googleの権限確認を完了します。
6. 表示されたURLのうち、末尾が /exec のURLをコピーします。

## 4. 動作確認
ブラウザで次を開きます。

GAS_EXEC_URL?op=health

次のJSONが表示されればGAS公開は成功です。

~~~json
{"ok":true,"service":"Remote Pairing API","version":"1.0.0"}
~~~

## 5. セキュリティ
- ABLY_API_KEYはScript Propertiesのみに保管します。
- Ably API KeyのCapabilityは remote:* のpublish/subscribeに限定します。
- QRのペアリング用秘密情報は約2分で失効し、一度だけ使用できます。
- 初期版はブラウザ1台を登録します。Android側から待機を再発行すると、古い未使用QRは失効します。
- Androidの端末秘密情報はAndroid Keystoreで暗号化して保管します。
- ブラウザのコントローラートークンはブラウザストレージに保存されます。共有PCでは使用後にペアリングを失効してください。
- GASの公開APIへ長期APIキーを送らないでください。GAS内部からAblyへ短期トークン要求を行います。

## 6. 注意
Apps Scriptは認証時だけ利用します。画面・音声・操作のリアルタイム通信には使用しません。
