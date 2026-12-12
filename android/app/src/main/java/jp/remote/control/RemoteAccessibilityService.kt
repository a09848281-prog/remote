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
 * User-enabled input adapter. It deliberately does not inspect window nodes,
 * text, notifications, passwords or app content.
 */
class RemoteAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() {
        super.onServiceConnected()
        activeService = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit

    override fun onInterrupt() {
        if (activeService === this) activeService = null
    }

    override fun onDestroy() {
        if (activeService === this) activeService = null
        super.onDestroy()
    }

    companion object {
        @Volatile private var activeService: RemoteAccessibilityService? = null

        fun dispatchTap(x: Float, y: Float, durationMs: Long = 60L): Boolean {
            if (!validPoint(x, y) || durationMs !in 20L..1_500L) return false
            val service = activeService ?: return false
            val bounds = service.screenBounds()
            val path = Path().apply { moveTo(px(x, bounds), py(y, bounds)) }
            return service.dispatchGesture(
                GestureDescription.Builder()
                    .addStroke(GestureDescription.StrokeDescription(path, 0L, durationMs))
                    .build(), null, null
            )
        }

        fun dispatchSwipe(
            x1: Float, y1: Float, x2: Float, y2: Float, durationMs: Long = 350L
        ): Boolean {
            if (!validPoint(x1, y1) || !validPoint(x2, y2) || durationMs !in 40L..5_000L) return false
            val service = activeService ?: return false
            val bounds = service.screenBounds()
            val path = Path().apply {
                moveTo(px(x1, bounds), py(y1, bounds))
                lineTo(px(x2, bounds), py(y2, bounds))
            }
            return service.dispatchGesture(
                GestureDescription.Builder()
                    .addStroke(GestureDescription.StrokeDescription(path, 0L, durationMs))
                    .build(), null, null
            )
        }

        fun dispatchPinch(
            x1: Float, y1: Float, x2: Float, y2: Float,
            x1b: Float, y1b: Float, x2b: Float, y2b: Float,
            durationMs: Long = 350L
        ): Boolean {
            val values = listOf(x1, y1, x2, y2, x1b, y1b, x2b, y2b)
            if (values.any { !it.isFinite() || it !in 0f..1f } || durationMs !in 80L..2_500L) return false
            val service = activeService ?: return false
            val bounds = service.screenBounds()
            val first = Path().apply {
                moveTo(px(x1, bounds), py(y1, bounds))
                lineTo(px(x1b, bounds), py(y1b, bounds))
            }
            val second = Path().apply {
                moveTo(px(x2, bounds), py(y2, bounds))
                lineTo(px(x2b, bounds), py(y2b, bounds))
            }
            val builder = GestureDescription.Builder()
                .addStroke(GestureDescription.StrokeDescription(first, 0L, durationMs))
                .addStroke(GestureDescription.StrokeDescription(second, 0L, durationMs))
            return service.dispatchGesture(builder.build(), null, null)
        }

        private fun validPoint(x: Float, y: Float) =
            x.isFinite() && y.isFinite() && x in 0f..1f && y in 0f..1f

        private fun px(value: Float, bounds: Rect) =
            (value * (bounds.width() - 1)).coerceIn(0f, (bounds.width() - 1).toFloat())

        private fun py(value: Float, bounds: Rect) =
            (value * (bounds.height() - 1)).coerceIn(0f, (bounds.height() - 1).toFloat())

        private fun RemoteAccessibilityService.screenBounds(): Rect {
            val manager = getSystemService(WINDOW_SERVICE) as WindowManager
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                manager.maximumWindowMetrics.bounds
            } else {
                @Suppress("DEPRECATION")
                val point = Point().also { manager.defaultDisplay.getRealSize(it) }
                Rect(0, 0, point.x, point.y)
            }
        }
    }
}
