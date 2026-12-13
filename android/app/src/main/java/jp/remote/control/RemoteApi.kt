package jp.remote.control

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class PairSession(
    val pairId: String,
    val pairSecret: String,
    val deviceSecret: String,
    val channelName: String,
    val expiresAt: Long
)

object RemoteApi {
    const val DEFAULT_API_URL = "https://script.google.com/macros/s/AKfycbwnJVDglFpsh0UezC0la0VcqoR1xNTYujYsY-jX9r36orvIgxp4uhY_Vg3TU5s1hH-rsA/exec"

    fun createPair(apiUrl: String): PairSession =
        requestPair(apiUrl, mapOf("op" to "create"))

    fun refreshPair(apiUrl: String, pairId: String, deviceSecret: String): PairSession =
        requestPair(apiUrl, mapOf("op" to "refresh", "pairId" to pairId, "proof" to deviceSecret))

    private fun requestPair(apiUrl: String, params: Map<String, String>): PairSession {
        val base = apiUrl.trim()
        require(base.startsWith("https://") && base.endsWith("/exec")) {
            "GASのHTTPS /exec URLを入力してください。"
        }
        val query = params.entries.joinToString("&") {
            encode(it.key) + "=" + encode(it.value)
        }
        val separator = if (base.contains("?")) "&" else "?"
        val connection = (URL(base + separator + query).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 15_000
            readTimeout = 20_000
            instanceFollowRedirects = true
            setRequestProperty("Accept", "application/json")
        }
        try {
            val code = connection.responseCode
            val body = (if (code in 200..299) connection.inputStream else connection.errorStream)
                ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (code !in 200..299) error("GAS APIエラー ($code): " + body.take(300))
            val json = JSONObject(body)
            if (!json.optBoolean("ok")) error(json.optString("error", "GAS APIが失敗しました。"))
            return PairSession(
                pairId = json.getString("pairId"),
                pairSecret = json.getString("pairSecret"),
                deviceSecret = json.getString("deviceSecret"),
                channelName = json.getString("channelName"),
                expiresAt = json.getLong("expiresAt")
            )
        } finally {
            connection.disconnect()
        }
    }

    fun buildDeviceAuthUrl(apiUrl: String, pairId: String, deviceSecret: String): String {
        val params = mapOf(
            "op" to "auth", "role" to "device",
            "pairId" to pairId, "proof" to deviceSecret
        )
        val query = params.entries.joinToString("&") {
            encode(it.key) + "=" + encode(it.value)
        }
        return apiUrl.trim() + (if (apiUrl.contains("?")) "&" else "?") + query
    }

    private fun encode(value: String): String =
        URLEncoder.encode(value, Charsets.UTF_8.name())
}
