# 仕様監査：20件の設計バグ/未定義リスク

これは実装前の仕様監査です。すべてがコード上で再現済みという意味ではなく、仕様の矛盾・不足・実現不可能な保証を20件特定したものです。

| # | 重大度 | 問題 | 影響 | 修正方針 |
|---:|---|---|---|---|
| 01 | Critical | シグナリング、認証API、保存先が未決定 | QR認証・端末信頼・SDP交換を安全に実装できない | provider/authorityをADRで確定するまで本番接続禁止 |
| 02 | Critical | QRワンタイムトークンの形式・署名・失効・再利用対策が未定義 | QR盗撮・リプレイ・device/session取り違え | CSPRNG nonce、短いTTL、一回消費、署名/サーバー側状態、Android承認 |
| 03 | Critical | ブラウザ信頼登録の秘密鍵保存方法がない | XSS/ブラウザデータ窃取で長期アクセスを奪われる | WebCrypto鍵ペア、非抽出秘密鍵、厳格CSP、失効可能な公開鍵登録 |
| 04 | Critical | TURN禁止と全ネットワーク接続期待の混在 | UDP遮断/対称NAT/企業FWで直接接続できない | P2P成功率を保証しない。直接失敗を明示して終了 |
| 05 | High | relay candidateを拒否する実装要件がない | 将来設定変更で意図せずTURN経由となる可能性 | ICE設定STUNのみ、local/remote relay candidate拒否、selected pair監視 |
| 06 | High | MediaProjection同意が「接続のたび」か曖昧 | Android 14+でtoken再利用によるSecurityException | 各projection sessionで同意を要求しtokenを一度だけ使う |
| 07 | High | MediaProjectionの仮想ディスプレイ/Surface/停止コールバックが未定義 | 黒画面、リーク、停止検知不能 | lifecycle state machineとCallback/Surface解放を仕様化 |
| 08 | High | Android 14+ Foreground Service type/permission/起動順序が欠落 | MissingForegroundServiceTypeExceptionやSecurityException | projection/microphone等を分離し、必要typeと開始条件を定義 |
| 09 | High | AccessibilityServiceを万能な入力APIとして扱っている | 保護UI、IME、アプリ個別UI、OS制限で入力失敗 | 機能別能力表と明示エラー。代替APIを優先 |
| 10 | High | Accessibility APIの配布ポリシー/開示が未定義 | Google Play申請時の拒否・停止リスク | API利用目的・インアプリ開示・同意・Play宣言・配布経路を決める |
| 11 | High | 複数指/同時操作が保証表現になっている | Android側ジェスチャーAPIや端末差で再現不能 | 端末別に複数strokeを検証し、未対応時は非対応と表示 |
| 12 | High | 日本語IME/キー同時押しの実装方式がない | 文字化け、変換候補やショートカット操作不可 | text commitとkey eventを分け、IME方式を実機試験 |
| 13 | High | 画面ロック・FLAG_SECURE・DRMの挙動が未定義 | 黒画面/一部コンテンツ欠落を誤って通信障害と判断 | 保護コンテンツは取得不可と表示。回避機能は作らない |
| 14 | High | 音声の取得元/Android playback capture制約が曖昧 | 他アプリ音声・通話音声を取得できない場合 | マイクと内部再生音を別機能として扱い、許可範囲のみ対応 |
| 15 | High | 画面回転時のキャプチャサイズとタッチ座標更新が分離 | 映像ずれ、操作座標ずれ、レターボックス | resize callback、orientation version、座標変換を同じ状態更新にする |
| 16 | Medium | iPad/SafariのWebRTC・PWA・自動再生の対応範囲がない | 音声再生停止、バックグラウンド中の切断 | Safari/iPadOSの最低版を決定し実機互換表を作る |
| 17 | Medium | 操作権が「1ブラウザ」だけで排他の実装がない | 同時制御・古いブラウザの権限残存 | authority側の期限付きlease、単調seq、明示的revoke |
| 18 | Medium | 月間通信量集計の永続化/リセット基準がない | ブラウザ消去・月跨ぎ・端末時刻変更で誤計上 | authoritative store、UTC period key、counter reset/rollover処理 |
| 19 | Medium | keep-screen-on/輝度変更の復元条件が不足 | 電池消費、設定を元に戻せない | 元値の保存、接続終了/クラッシュ回復、ユーザー変更の尊重 |
| 20 | Medium | ネットワーク切替時の再接続競合/旧PC破棄条件が未定義 | 二重PeerConnection、古いICE候補、復旧ループ | generation/session ID、再試行上限、旧PC close、stale event拒否 |

## 実装時に追加した回帰テスト
- relay candidate local/remote両方拒否
- 期限切れ/リプレイ/未知protocolの拒否
- 回転後の動画寸法と正規化座標
- DataChannelが閉じた時の操作停止
- 旧セッションのcommand reject
- サービスが無効/停止済みのとき操作不可
- MediaProjection終了コールバックでリソース解放
- WebRTC statsカウンターが減少/リセットした場合の差分計測

## 配布前ブロッカー
Google Play配布を選ぶ場合、AccessibilityService使用目的と必要な開示・同意・Play Console宣言を個別に満たす必要があります。Accessibility APIを隠れて有効化したり、Androidの保護・通知・同意を回避する設計は採用しません。
