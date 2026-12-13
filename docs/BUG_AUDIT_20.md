# 現行コード監査：不具合・リリース阻害事項20件

監査対象：`main` の Android / Web / GAS / PWA 実装（2026-12-13時点）。
これはソースコードの静的レビューです。実機での再現試験を行ったという意味ではありません。
「修正済み」は今回の修正をmainへコミット済み、「未修正」は残っている問題、「未検証」は実機や運用試験が必要な項目です。

| # | 状態 | 重大度 | 発見事項 | 影響・対応 |
|---:|---|---|---|---|
| 01 | 修正済み | High | Activityがバックグラウンド中に届いた接続要求をUIが取りこぼす可能性 | onStartでService状態を問い合わせ、保留中joinを再通知するよう修正。 |
| 02 | 修正済み | High | Android停止通知にsessionIdがなく、Web側のsession照合で停止通知が無視される | active/pending sessionIdを含めてdevice-stoppedを送るよう修正。 |
| 03 | 修正済み | High | 2本指操作で先に離した指がpinch送信後、もう片方の指でtap/swipeとして誤送信される | pinch参加pointerを追跡し、二重操作を抑止。 |
| 04 | 修正済み | Medium | 2本指操作中のpointercancel後、残った指が単独tap扱いになる可能性 | pinch cancel時に残りのpointerも抑止。 |
| 05 | 修正済み | Medium | PCの右クリックがAndroid画面へのtapとして解釈される | 左ボタン以外を無視し、contextmenuを抑止。 |
| 06 | 修正済み | High | Web切断時、Ably stop送信直後にchannel/clientを閉じるため通知が失われる可能性 | close前にDataChannelでsession.stopを送るよう修正。Ably通知はbest effortのまま。 |
| 07 | 修正済み | Low | 映像受信byteだけを計測しているのにUIが「送受信量」と表示 | 表示を「映像受信量」に変更。音声やDataChannelの合計値ではない。 |
| 08 | 修正済み | Low | Primary buttonが有効になってもdisabled時と同じ見た目 | enabled/disabled状態のCSSを分離。 |
| 09 | 修正済み | Medium | PWAのService Worker cache nameが変わらず、更新したJS/CSSが古いキャッシュで残る可能性 | cache nameをv3へ更新して新しいshellを再取得するよう修正。 |
| 10 | 修正済み | Medium | SDP/ICE準備中に候補が大量到着するとpendingCandidatesが無制限に増える | WebとAndroid双方で保留候補を最大256件に制限。 |
| 11 | 未修正 | Critical | ICE restartのoffer/answer処理が片側だけ | Webはfailed時に新offerを送るがAndroidはofferを受けてanswerを返さず、Web側もanswer処理がない。ネットワーク切替後の自動復旧が失敗する。双方のrenegotiation state machineが必要。 |
| 12 | 未修正 | High | ICE disconnected状態の復旧処理が弱い | Webはfailed時のみICE restartを試す。Android側はICE stateを表示するだけ。disconnectedの猶予・復旧・timeout処理が必要。 |
| 13 | 未修正 | High | ブラウザのvideo track ended / muteをUIへ反映しない | 映像が止まっても最後のフレームが残り、接続中に見える可能性。track lifecycle監視とfreeze timeoutが必要。 |
| 14 | 未修正 | High | Ablyのconnection state / channel attach・subscribe失敗の再試行とUI同期が不十分 | Ably切断後、join/SDP/ICEシグナリングが届かない状態を検知・回復できない可能性。 |
| 15 | 未検証 | High | 画面回転・画面サイズ変更と操作座標変換の同期 | VideoTrackの実フレーム寸法とAccessibilityServiceの画面boundsが別々に更新される。回転直後の誤タップを実機で試験する必要。 |
| 16 | 未修正 | High | ブラウザのcontroller secretをlocalStorageに長期保存 | 共有PCやXSSの影響を受ける。WebCrypto非抽出鍵・ブラウザ単位の失効管理へ移行する必要。 |
| 17 | 未修正 | High | ペアリングproofとトークン要求値がGET URLのqueryとして送られる | URLログ/診断ログへ残るリスク。POST受け口または短命challenge交換方式へ移行し、URLへ秘密を載せない設計が望ましい。 |
| 18 | 未修正 | High | GASのcreate / auth endpointにrate limit・不正利用抑制がない | 公開APIを大量呼び出しされるとScript Properties / UrlFetch / 実行quotaを圧迫し得る。制限・監視・古いペア情報の清掃が必要。 |
| 19 | 未実装 | Medium | 月間通信量の永続集計・月次リセット・上限制御がない | Web画面の値は現在のセッション中の映像受信byteだけ。ブラウザを閉じると消え、月間使用量ではない。 |
| 20 | 未検証/未実装 | Critical | 実機E2E・長時間負荷・全ネットワーク組合せ・本番署名の検証が未完了 | CIはWeb unit testsとAPK compileまで。実接続、Android省電力、発熱、音声、複数viewer、Play/本番配布署名は未完了。 |

## 今回修正した範囲

- Androidの接続要求再通知と停止通知のsession binding
- Webの2本指操作・pointer cancel・右クリック判定
- Web切断時のDataChannel stop送信
- 受信量ラベルと操作ボタン表示
- PWAのキャッシュ世代更新
- ICE候補保留キューの上限

## リリース判定

現状は **開発用試験ビルド** です。CI成功だけでは遠隔操作全体を完成・商用品質と判定できません。
特に #11 のICE restartを修正し、Galaxy実機で初回接続・切断・Wi-Fi/モバイル切替を検証するまで、「自動再接続対応」とは表記しないでください。
