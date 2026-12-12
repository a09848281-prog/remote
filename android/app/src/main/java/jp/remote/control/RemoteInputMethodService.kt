package jp.remote.control

import android.inputmethodservice.InputMethodService
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.widget.TextView

/**
 * Lightweight IME bridge. It can commit text and common navigation keys into
 * the focused editor. IME composition/candidate UI remains owned by the
 * Android-selected keyboard; this is not a full desktop keyboard emulator.
 */
class RemoteInputMethodService : InputMethodService() {
    override fun onCreate() {
        super.onCreate()
        active = this
    }

    override fun onCreateInputView(): View =
        TextView(this).apply {
            text = "Remote keyboard — remote input bridge"
            textSize = 13f
            setPadding(20, 16, 20, 16)
        }

    override fun onDestroy() {
        if (active === this) active = null
        super.onDestroy()
    }

    companion object {
        @Volatile private var active: RemoteInputMethodService? = null
        private val mainHandler = Handler(Looper.getMainLooper())

        fun commitRemoteText(text: String) {
            if (text.isEmpty() || text.length > 2000) return
            mainHandler.post { active?.currentInputConnection?.commitText(text, 1) }
        }

        fun sendRemoteKey(key: String) {
            val keyCode = when (key) {
                "ENTER" -> KeyEvent.KEYCODE_ENTER
                "BACKSPACE" -> KeyEvent.KEYCODE_DEL
                "TAB" -> KeyEvent.KEYCODE_TAB
                "ESCAPE" -> KeyEvent.KEYCODE_ESCAPE
                "LEFT" -> KeyEvent.KEYCODE_DPAD_LEFT
                "RIGHT" -> KeyEvent.KEYCODE_DPAD_RIGHT
                "UP" -> KeyEvent.KEYCODE_DPAD_UP
                "DOWN" -> KeyEvent.KEYCODE_DPAD_DOWN
                "HOME" -> KeyEvent.KEYCODE_MOVE_HOME
                "END" -> KeyEvent.KEYCODE_MOVE_END
                "DELETE" -> KeyEvent.KEYCODE_FORWARD_DEL
                else -> return
            }
            mainHandler.post {
                val connection = active?.currentInputConnection ?: return@post
                connection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, keyCode))
                connection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, keyCode))
            }
        }
    }
}
