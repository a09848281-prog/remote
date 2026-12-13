# 統合仕様書 v1.1（実装状態を反映）

## 1. 目的
Android端末1台を、PC・iPad・別スマートフォンのHTTPS Web/PWAから、端末所有者が明示的に許可した範囲で遠隔表示・操作する。Root不要。Android OSが許可しない内容や操作は回避しない。

## 2. 現在の構成
- Android: Kotlin APK、MediaProjection、Foreground Service、WebRTC。
- Web: JavaScript ES modules、PWA、WebRTC receiver、DataChannel操作UI。
- 認証: GASがペア情報と短期Ably tokenを発行。
- シグナリング: Ably Pub/Sub。join / SDP / ICEのみ。
- メディア/操作: 接続成立後はWebRTC直接P2P。映像はVideoTrack、入力はDataChannel。
- ICE: Google STUN。TURN/SFU/VPS/独自中継なし。直接接続できないネットワークでは接続不可。

## 3. 現在実装済み（ソース上）
- AndroidでQR発行。GAS側QR challenge期限は約2分、原則1回限り。
- Android device secretはAndroid Keystoreで暗号化。
- GASはAbly API keyをScript Propertiesから読み、チャンネル限定の短期tokenを発行。
- Android MediaProjection画面をWebRTC VideoTrackで送信。
- Web側からDataChannelでtap / swipe / pinch / text commit / navigation key / quality変更。
- 操作はAndroid AccessibilityServiceとIMEをユーザーが手動有効化した場合だけ実行。
- 通知から待機/共有サービスを停止。
- Web側で映像サイズ、fps、bitrate、RTT、packet loss等の統計を表示。
- GitHub ActionsでWebテストとDebug APKビルド。

## 4. セキュリティ境界
- 画面共有はAndroid OSのMediaProjection許可ダイアログで毎回承認する。
- AccessibilityService/IMEをアプリが勝手に有効化することはない。
- 画面・音声の記録保存なし。
- Ablyの長期API keyをブラウザ/APKに埋め込まない。
- TURNを自動で有効にしない。

## 5. 現在の既知の制限
- TURNなしのため、UDP遮断・対称型NAT・一部企業/学校/ホテルWi-Fiでは接続できない。
- ICE restartのoffer/answer往復コードを実装したが、実機のネットワーク切替試験は未完了であり、自動再接続は保証しない。
- Androidの画面回転と座標対応、複数画面/表示領域の端末差は実機確認が必要。
- 日本語IMEはcommit text中心で、フル物理キーボード互換ではない。
- 双方向音声、月間通信量の永続化、複数ブラウザ同時接続と排他操作権、製品版署名は未実装。
- ブラウザの長期controller secretはlocalStorageに保管される現実装上の制限がある。

## 6. 品質ゲート
CI成功はビルドと自動テストの通過を意味するだけで、実機遠隔操作の成功ではない。Android実機と複数ブラウザ/複数ネットワークで、映像、座標、回転、切断、復旧、長時間負荷を検証してから製品版とする。
