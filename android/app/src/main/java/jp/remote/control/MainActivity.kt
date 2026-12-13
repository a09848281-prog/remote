package jp.remote.control

import android.Manifest
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import java.net.URLEncoder
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private val executor = Executors.newSingleThreadExecutor()
    private lateinit var apiInput: EditText
    private lateinit var webInput: EditText
    private lateinit var statusText: TextView
    private lateinit var shareButton: Button
    private lateinit var qrImage: ImageView
    private lateinit var secureStore: SecurePairStore
    private var receiverRegistered = false
    private var apiUrl = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        secureStore = SecurePairStore(this)
        apiUrl = getPreferences(MODE_PRIVATE).getString("api_url", "").orEmpty()
        buildUi()
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 500)
        }
        if (intent?.action == RemoteForegroundService.ACTION_STOP) stopWaiting()
    }

    override fun onStart() {
        super.onStart()
        val filter = IntentFilter().apply {
            addAction(RemoteForegroundService.ACTION_JOIN_REQUEST)
            addAction(RemoteForegroundService.ACTION_STATUS)
        }
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(serviceReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(serviceReceiver, filter)
        }
        receiverRegistered = true
        // Restore a pending join request when the Activity returns from background.
        startService(Intent(this, RemoteForegroundService::class.java).setAction(RemoteForegroundService.ACTION_QUERY_STATE))
    }

    override fun onStop() {
        if (receiverRegistered) {
            unregisterReceiver(serviceReceiver)
            receiverRegistered = false
        }
        super.onStop()
    }

    private val serviceReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                RemoteForegroundService.ACTION_JOIN_REQUEST -> {
                    shareButton.isEnabled = true
                    setStatus("接続要求を受信しました。内容を確認し、画面共有を許可する場合は下のボタンを押してください。")
                }
                RemoteForegroundService.ACTION_STATUS ->
                    setStatus(intent.getStringExtra(RemoteForegroundService.EXTRA_STATUS).orEmpty())
            }
        }
    }

    private fun buildUi() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(22), dp(20), dp(24))
            setBackgroundColor(0xFFF7F8FA.toInt())
        }
        root.addView(TextView(this).apply {
            text = "Remote"
            textSize = 28f
            setTextColor(0xFF202A38.toInt())
        })
        root.addView(TextView(this).apply {
            text = "Android Web Remote Control · 0.2.0-dev"
            textSize = 12f
            setTextColor(0xFF7D8793.toInt())
            setPadding(0, dp(3), 0, dp(18))
        })

        apiInput = EditText(this).apply {
            hint = "Google Apps Script WebアプリURL（/exec）"
            textSize = 13f
            setSingleLine(true)
            setText(getPreferences(MODE_PRIVATE).getString("api_url", ""))
        }
        root.addView(apiInput)

        webInput = EditText(this).apply {
            hint = "WebアプリURL（GitHub Pages）"
            textSize = 13f
            setSingleLine(true)
            setText(getPreferences(MODE_PRIVATE).getString(
                "web_url", "https://a09848281-prog.github.io/remote/"
            ))
        }
        root.addView(webInput)

        root.addView(Button(this).apply {
            text = "接続待機を開始・QR表示"
            setOnClickListener { startWaiting() }
        })

        shareButton = Button(this).apply {
            text = "画面共有を許可して接続"
            isEnabled = false
            setOnClickListener { requestScreenCapture() }
        }
        root.addView(shareButton)

        root.addView(Button(this).apply {
            text = "ユーザー補助を手動設定"
            setOnClickListener {
                Toast.makeText(
                    this@MainActivity,
                    "Remote gesture controlを必要な場合だけ手動で有効化してください。",
                    Toast.LENGTH_LONG
                ).show()
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        })

        root.addView(Button(this).apply {
            text = "Remoteキーボードを設定"
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_INPUT_METHOD_SETTINGS))
                Toast.makeText(
                    this@MainActivity,
                    "Remote keyboardを有効化し、使用するIMEとして選択してください。",
                    Toast.LENGTH_LONG
                ).show()
            }
        })

        root.addView(Button(this).apply {
            text = "待機・画面共有を停止"
            setOnClickListener { stopWaiting() }
        })

        statusText = TextView(this).apply {
            text = "未接続 — Android側で待機を開始してください。"
            textSize = 13f
            setTextColor(0xFF475361.toInt())
            setPadding(0, dp(14), 0, dp(10))
        }
        root.addView(statusText)

        qrImage = ImageView(this).apply {
            adjustViewBounds = true
            scaleType = ImageView.ScaleType.FIT_CENTER
            visibility = View.GONE
        }
        root.addView(qrImage, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(280)
        ))

        root.addView(TextView(this).apply {
            text = "重要：接続要求を受けただけでは画面は共有されません。画面共有は毎回この端末のAndroid OSダイアログで許可してください。通知またはこの画面の停止ボタンでいつでも切断できます。"
            textSize = 12f
            setTextColor(0xFF7C8794.toInt())
            setPadding(0, dp(12), 0, 0)
        })

        setContentView(ScrollView(this).apply { addView(root) })
    }

    private fun startWaiting() {
        val api = apiInput.text.toString().trim()
        val web = webInput.text.toString().trim().trimEnd('/')
        if (!api.startsWith("https://") || !api.endsWith("/exec") || !web.startsWith("https://")) {
            setStatus("GASのHTTPS /exec URLとWebのHTTPS URLを入力してください。")
            return
        }
        apiUrl = api
        getPreferences(MODE_PRIVATE).edit()
            .putString("api_url", api)
            .putString("web_url", web)
            .apply()
        setStatus("ペアリングを準備しています…")
        executor.execute {
            try {
                val stored = secureStore.load()
                val pair = if (stored == null) {
                    RemoteApi.createPair(api)
                } else {
                    RemoteApi.refreshPair(api, stored.pairId, stored.deviceSecret)
                }
                secureStore.save(StoredPair(pair.pairId, pair.deviceSecret))
                val qrUrl = buildQrUrl(web, api, pair)
                val bitmap = makeQr(qrUrl)
                runOnUiThread {
                    qrImage.setImageBitmap(bitmap)
                    qrImage.visibility = View.VISIBLE
                    shareButton.isEnabled = false
                    setStatus("QRを読み取ってください。ブラウザから接続要求が届いたら、この端末で画面共有を許可します。")
                }
                val service = Intent(this, RemoteForegroundService::class.java).apply {
                    action = RemoteForegroundService.ACTION_START_WAIT
                    putExtra(RemoteForegroundService.EXTRA_API_URL, api)
                    putExtra(RemoteForegroundService.EXTRA_PAIR_ID, pair.pairId)
                    putExtra(RemoteForegroundService.EXTRA_DEVICE_SECRET, pair.deviceSecret)
                }
                if (Build.VERSION.SDK_INT >= 26) startForegroundService(service) else startService(service)
            } catch (error: Exception) {
                runOnUiThread { setStatus("待機開始エラー: " + error.message) }
            }
        }
    }

    private fun buildQrUrl(web: String, api: String, pair: PairSession): String {
        return web + "/?pairId=" + enc(pair.pairId) +
            "&pairSecret=" + enc(pair.pairSecret) +
            "&api=" + enc(api)
    }

    private fun makeQr(contents: String): Bitmap {
        val matrix = QRCodeWriter().encode(contents, BarcodeFormat.QR_CODE, 720, 720)
        val pixels = IntArray(720 * 720)
        for (y in 0 until 720) {
            for (x in 0 until 720) {
                pixels[y * 720 + x] =
                    if (matrix[x, y]) 0xFF17202B.toInt() else 0xFFFFFFFF.toInt()
            }
        }
        return Bitmap.createBitmap(pixels, 720, 720, Bitmap.Config.ARGB_8888)
    }

    private fun requestScreenCapture() {
        val stored = secureStore.load()
        if (stored == null || apiUrl.isBlank()) {
            setStatus("先に接続待機を開始してください。")
            return
        }
        val manager = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        startActivityForResult(manager.createScreenCaptureIntent(), REQUEST_SCREEN_CAPTURE)
    }

    @Deprecated("Uses platform MediaProjection consent result")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQUEST_SCREEN_CAPTURE) return
        if (resultCode != RESULT_OK || data == null) {
            setStatus("画面共有は許可されませんでした。接続は開始しません。")
            return
        }
        val service = Intent(this, RemoteForegroundService::class.java).apply {
            action = RemoteForegroundService.ACTION_START_SHARE
            putExtra(RemoteForegroundService.EXTRA_RESULT_CODE, resultCode)
            putExtra(RemoteForegroundService.EXTRA_PROJECTION_DATA, data)
        }
        startService(service)
        shareButton.isEnabled = false
        setStatus("画面共有を開始しました。Androidの画面共有インジケーターが表示されます。")
    }

    private fun stopWaiting() {
        startService(Intent(this, RemoteForegroundService::class.java).setAction(RemoteForegroundService.ACTION_STOP))
        shareButton.isEnabled = false
        qrImage.visibility = View.GONE
        setStatus("停止しました。再待機するには開始ボタンを押してください。")
    }

    private fun setStatus(message: String) {
        if (::statusText.isInitialized) statusText.text = message
    }

    private fun enc(value: String) = URLEncoder.encode(value, Charsets.UTF_8.name())
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    override fun onDestroy() {
        executor.shutdownNow()
        super.onDestroy()
    }

    companion object {
        private const val REQUEST_SCREEN_CAPTURE = 501
    }
}
