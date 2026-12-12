package jp.remote.control

import android.inputmethodservice.InputMethodService
import android.view.KeyEvent
import android.view.View
import android.widget.TextView
import android.os.Handler
import android.os.Looper

class RemoteInputMethodService : InputMethodService() {
    override fun onCreate() {
        super.onCreate()
        active = this
    }

    override fun onCreateInputView(): View =
        TextView(this).apply {
            text = "Remote keyboard — remote input ready"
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
            if (text.isEmpty() || text.length > 2_000) return
            mainHandler.post { active?.currentInputConnection?.commitText(text, 1) }
        }

        fun sendRemoteKey(key: String) {
            val code = when (key) {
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
                connection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
                connection.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
            }
        }
    }
}
