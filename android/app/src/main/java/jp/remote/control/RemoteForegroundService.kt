package jp.remote.control

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import io.ably.pubsub.device.PubSubDevice
import io.ably.pubsub.realtime.Channel
import io.ably.pubsub.realtime.PubSubRealtimeClient
import org.json.JSONObject

class RemoteForegroundService : Service() {
    private var realtime: PubSubRealtimeClient? = null
    private var channel: Channel? = null
    private var rtcHost: RtcScreenHost? = null
    private var pendingJoinSession = ""
    private var activeSessionId = ""
    private var pairId = ""
    private var deviceSecret = ""
    private var apiUrl = ""

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START_WAIT -> {
                apiUrl = intent.getStringExtra(EXTRA_API_URL).orEmpty()
                pairId = intent.getStringExtra(EXTRA_PAIR_ID).orEmpty()
                deviceSecret = intent.getStringExtra(EXTRA_DEVICE_SECRET).orEmpty()
                if (!apiUrl.startsWith("https://") || pairId.isBlank() || deviceSecret.isBlank()) {
                    stopSelf()
                    return START_NOT_STICKY
                }
                startForegroundCompat(notification("接続待機中"), ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
                connectSignaling()
            }
            ACTION_QUERY_STATE -> {
                if (pendingJoinSession.isNotBlank()) {
                    sendBroadcast(Intent(ACTION_JOIN_REQUEST).setPackage(packageName))
                    status("接続要求を受信しています。画面共有の許可待ちです。")
                } else if (realtime == null) {
                    stopSelfResult(startId)
                } else {
                    status("接続待機中")
                }
            }
            ACTION_START_SHARE -> {
                val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, 0)
                val data = if (Build.VERSION.SDK_INT >= 33) {
                    intent.getParcelableExtra(EXTRA_PROJECTION_DATA, Intent::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(EXTRA_PROJECTION_DATA)
                }
                if (resultCode != android.app.Activity.RESULT_OK || data == null || pendingJoinSession.isBlank()) {
                    updateNotification("画面共有を開始できません")
                    return START_NOT_STICKY
                }
                var types = ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE or
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                startForegroundCompat(notification("画面共有を開始しています"), types)
                startScreenShare(data, pendingJoinSession)
            }
            ACTION_STOP -> {
                stopAll()
                stopSelf()
            }
        }
        return START_NOT_STICKY
    }

    private fun connectSignaling() {
        if (realtime != null) return
        try {
            val authUrl = RemoteApi.buildDeviceAuthUrl(apiUrl, pairId, deviceSecret)
            realtime = PubSubDevice.clientBuilder()
                .authUrl(authUrl)
                .clientId("remote-device-" + pairId)
                .build()
            channel = realtime!!.channels.get("remote:" + pairId)
            channel!!.subscribe { message ->
                if (message.name != "signal") return@subscribe
                val signal = runCatching { JSONObject(message.data.toString()) }.getOrNull() ?: return@subscribe
                if (signal.optString("from") == "device") return@subscribe
                handleSignal(signal)
            }
            status("Ablyシグナリング接続中")
        } catch (error: Exception) {
            Log.e(TAG, "Ably connect failed", error)
            updateNotification("シグナリング接続エラー")
            status("Ably接続エラー: " + error.message)
        }
    }

    private fun handleSignal(signal: JSONObject) {
        when (signal.optString("type")) {
            "join" -> {
                val requestedSession = signal.optString("sessionId")
                if (requestedSession.length !in 16..128) return
                pendingJoinSession = requestedSession
                updateNotification("接続要求あり — 画面共有の許可が必要です")
                sendBroadcast(Intent(ACTION_JOIN_REQUEST).setPackage(packageName))
                status("接続要求を受信しました。Android側の許可待ちです。")
            }
            "offer", "answer", "candidate", "stop" -> rtcHost?.handleSignal(signal)
        }
    }

    private fun startScreenShare(projectionData: Intent, sessionId: String) {
        pendingJoinSession = ""
        activeSessionId = sessionId
        runCatching { rtcHost?.stop() }
        try {
            rtcHost = RtcScreenHost(
                context = this,
                sessionId = sessionId,
                projectionData = projectionData,
                sendSignal = { signal -> channel?.publish("signal", signal.toString()) },
                status = { value ->
                    status(value)
                    updateNotification(if (value == "stopped") "画面共有終了" else "画面共有中 — " + value)
                }
            )
            rtcHost?.createOffer()
            updateNotification("画面共有中 — WebRTC直接接続を確立しています")
        } catch (error: Exception) {
            Log.e(TAG, "Screen share failed", error)
            updateNotification("画面共有開始エラー")
            status("画面共有開始エラー: " + error.message)
            rtcHost?.stop()
            rtcHost = null
        }
    }

    private fun stopAll() {
        val notifySession = activeSessionId.ifBlank { pendingJoinSession }
        runCatching { rtcHost?.stop() }
        rtcHost = null
        if (notifySession.isNotBlank()) {
            runCatching {
                channel?.publish("signal", JSONObject()
                    .put("from", "device")
                    .put("type", "device-stopped")
                    .put("sessionId", notifySession)
                    .toString())
            }
        }
        runCatching { channel?.detach() }
        runCatching { realtime?.close() }
        channel = null
        realtime = null
        pendingJoinSession = ""
        activeSessionId = ""
        status("停止しました")
    }

    private fun notification(text: String): Notification {
        val open = PendingIntent.getActivity(
            this, 1, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stop = PendingIntent.getService(
            this, 2, Intent(this, RemoteForegroundService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL_ID)
        else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentTitle("Remote — Android Web Control")
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, "停止", stop).build())
            .build()
    }

    private fun startForegroundCompat(note: Notification, types: Int) {
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, note, types)
        else startForeground(NOTIFICATION_ID, note)
    }

    private fun updateNotification(text: String) {
        (getSystemService(NOTIFICATION_SERVICE) as NotificationManager)
            .notify(NOTIFICATION_ID, notification(text))
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Remote接続状態", NotificationManager.IMPORTANCE_LOW)
            )
        }
    }

    private fun status(value: String) {
        sendBroadcast(Intent(ACTION_STATUS).setPackage(packageName).putExtra(EXTRA_STATUS, value))
    }

    override fun onDestroy() {
        stopAll()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_START_WAIT = "jp.remote.control.START_WAIT"
        const val ACTION_START_SHARE = "jp.remote.control.START_SHARE"
        const val ACTION_QUERY_STATE = "jp.remote.control.QUERY_STATE"
        const val ACTION_STOP = "jp.remote.control.STOP"
        const val ACTION_JOIN_REQUEST = "jp.remote.control.JOIN_REQUEST"
        const val ACTION_STATUS = "jp.remote.control.STATUS"
        const val EXTRA_STATUS = "status"
        const val EXTRA_API_URL = "apiUrl"
        const val EXTRA_PAIR_ID = "pairId"
        const val EXTRA_DEVICE_SECRET = "deviceSecret"
        const val EXTRA_RESULT_CODE = "resultCode"
        const val EXTRA_PROJECTION_DATA = "projectionData"
        private const val TAG = "RemoteForegroundService"
        private const val CHANNEL_ID = "remote_foreground"
        private const val NOTIFICATION_ID = 7301
    }
}
