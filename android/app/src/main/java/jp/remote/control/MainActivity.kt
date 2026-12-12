package jp.remote.control

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.view.ViewGroup
import android.view.accessibility.AccessibilityManager
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {
    private val preferences by lazy { getSharedPreferences("remote_preferences", MODE_PRIVATE) }
    private lateinit var serviceStatus: TextView
    private lateinit var disclosureCheck: CheckBox
    private lateinit var settingsButton: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(28), dp(22), dp(24))
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        root.addView(TextView(this).apply {
            text = getString(R.string.app_name)
            textSize = 27f
            setTextColor(0xFF202A38.toInt())
        })

        root.addView(TextView(this).apply {
            text = "Android Web遠隔操作 — 開発版 0.1.0"
            textSize = 14f
            setTextColor(0xFF687383.toInt())
            setPadding(0, dp(6), 0, dp(20))
        })

        serviceStatus = TextView(this).apply {
            textSize = 15f
            setTextColor(0xFF344050.toInt())
            setPadding(dp(14), dp(14), dp(14), dp(14))
            setBackgroundColor(0xFFF0F3F6.toInt())
        }
        root.addView(serviceStatus)

        root.addView(TextView(this).apply {
            text = "ユーザー補助機能の利用について"
            textSize = 18f
            setTextColor(0xFF202A38.toInt())
            setPadding(0, dp(22), 0, dp(8))
        })

        root.addView(TextView(this).apply {
            text = "このアプリは、ユーザーが有効化した場合に限り、ペアリング済みブラウザからユーザー自身が送信したタップ／スワイプ要求をAndroid上で実行するため、ユーザー補助サービスを使用します。画面の文字やウィンドウ内容を読み取る機能は実装していません。隠れた操作、同意の回避、保護画面の突破は行いません。接続機能はまだ未実装です。"
            textSize = 14f
            setTextColor(0xFF4F5B69.toInt())
            setLineSpacing(dp(3).toFloat(), 1.05f)
        })

        disclosureCheck = CheckBox(this).apply {
            text = "利用目的と注意事項を理解しました"
            textSize = 14f
            isChecked = preferences.getBoolean(KEY_DISCLOSURE_ACK, false)
            setPadding(0, dp(12), 0, dp(8))
            setOnCheckedChangeListener { _, checked ->
                preferences.edit().putBoolean(KEY_DISCLOSURE_ACK, checked).apply()
                settingsButton.isEnabled = checked
            }
        }
        root.addView(disclosureCheck)

        settingsButton = Button(this).apply {
            text = "Androidのユーザー補助設定を開く"
            isEnabled = disclosureCheck.isChecked
            setOnClickListener {
                if (!disclosureCheck.isChecked) return@setOnClickListener
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        }
        root.addView(settingsButton)

        root.addView(TextView(this).apply {
            text = "この画面でサービスを自動的に有効化することはありません。Androidの設定画面で、この端末の所有者が手動で選択してください。接続待機・QR認証・画面共有・音声・Foreground Serviceはこれから実装します。"
            textSize = 12f
            setTextColor(0xFF7C8794.toInt())
            setPadding(0, dp(14), 0, 0)
        })

        setContentView(root)
        refreshServiceStatus()
    }

    override fun onResume() {
        super.onResume()
        if (::serviceStatus.isInitialized) refreshServiceStatus()
    }

    private fun refreshServiceStatus() {
        val manager = getSystemService(ACCESSIBILITY_SERVICE) as AccessibilityManager
        val enabled = manager.getEnabledAccessibilityServiceList(
            AccessibilityServiceInfo.FEEDBACK_ALL_MASK
        ).any { info ->
            val serviceInfo = info.resolveInfo.serviceInfo
            serviceInfo.packageName == packageName &&
                serviceInfo.name == RemoteAccessibilityService::class.java.name
        }
        serviceStatus.text = if (enabled) {
            "ユーザー補助サービス：有効（接続機能はまだ未実装）"
        } else {
            "ユーザー補助サービス：無効"
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    companion object {
        private const val KEY_DISCLOSURE_ACK = "accessibility_disclosure_ack"
    }
}
