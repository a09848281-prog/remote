package jp.remote.control

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.graphics.Point
import android.graphics.Rect
import android.os.Build
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent

/**
 * Explicit user-enabled gesture adapter.
 *
 * This is deliberately not connected to networking yet. The future authenticated
 * DataChannel dispatcher must validate session, sequence, expiry and coordinates
 * again before invoking these methods.
 */
class RemoteAccessibilityService : AccessibilityService() {

    override fun onServiceConnected() {
        super.onServiceConnected()
        activeService = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // The service does not inspect window text, node trees or app content.
    }

    override fun onInterrupt() {
        if (activeService === this) activeService = null
    }

    override fun onDestroy() {
        if (activeService === this) activeService = null
        super.onDestroy()
    }

    companion object {
        @Volatile
        private var activeService: RemoteAccessibilityService? = null

        /**
         * Dispatches one normalized tap. x/y must be in [0, 1].
         * Returns false when the service is not enabled or the OS rejects the gesture.
         */
        fun dispatchTap(x: Float, y: Float, durationMs: Long = 60L): Boolean {
            if (!x.isFinite() || !y.isFinite() || x !in 0f..1f || y !in 0f..1f) return false
            if (durationMs !in 20L..1_000L) return false
            val service = activeService ?: return false
            val bounds = service.getScreenBounds()
            val px = (x * (bounds.width() - 1)).coerceIn(0f, (bounds.width() - 1).toFloat())
            val py = (y * (bounds.height() - 1)).coerceIn(0f, (bounds.height() - 1).toFloat())
            val path = Path().apply { moveTo(px, py) }
            val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            return service.dispatchGesture(gesture, null, null)
        }

        /**
         * Dispatches one normalized swipe. Multi-finger gestures are intentionally
         * not exposed by this first adapter.
         */
        fun dispatchSwipe(
            x1: Float,
            y1: Float,
            x2: Float,
            y2: Float,
            durationMs: Long = 350L
        ): Boolean {
            val values = listOf(x1, y1, x2, y2)
            if (values.any { !it.isFinite() || it !in 0f..1f }) return false
            if (durationMs !in 40L..5_000L) return false
            val service = activeService ?: return false
            val bounds = service.getScreenBounds()
            fun px(value: Float) = (value * (bounds.width() - 1)).coerceIn(0f, (bounds.width() - 1).toFloat())
            fun py(value: Float) = (value * (bounds.height() - 1)).coerceIn(0f, (bounds.height() - 1).toFloat())
            val path = Path().apply {
                moveTo(px(x1), py(y1))
                lineTo(px(x2), py(y2))
            }
            val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs)
            val gesture = GestureDescription.Builder().addStroke(stroke).build()
            return service.dispatchGesture(gesture, null, null)
        }

        private fun RemoteAccessibilityService.getScreenBounds(): Rect {
            val windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                windowManager.maximumWindowMetrics.bounds
            } else {
                @Suppress("DEPRECATION")
                val point = Point().also { windowManager.defaultDisplay.getRealSize(it) }
                Rect(0, 0, point.x, point.y)
            }
        }
    }
}
