package jp.remote.control

import android.content.Context
import android.content.Intent
import android.graphics.Point
import android.graphics.Rect
import android.media.projection.MediaProjection
import android.os.Build
import android.util.Log
import android.view.WindowManager
import org.json.JSONObject
import org.webrtc.DataChannel
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.ScreenCapturerAndroid
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoSource
import org.webrtc.VideoTrack
import java.nio.ByteBuffer
import java.util.LinkedHashSet
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Owns one MediaProjection capture and one direct WebRTC peer.
 * No TURN server is configured. Relay candidates are rejected on both sides.
 */
class RtcScreenHost(
    private val context: Context,
    private val sessionId: String,
    projectionData: Intent,
    private val sendSignal: (JSONObject) -> Unit,
    private val status: (String) -> Unit
) {
    private val stopped = AtomicBoolean(false)
    private val eglBase = EglBase.create()
    private val factory: PeerConnectionFactory
    private val videoSource: VideoSource
    private val videoTrack: VideoTrack
    private val surfaceTextureHelper: SurfaceTextureHelper
    private val capturer: ScreenCapturerAndroid
    private val peer: PeerConnection
    private val dataChannel: DataChannel
    private var remoteDescriptionSet = false
    private var remoteOfferInProgress = false
    private val pendingCandidates = mutableListOf<IceCandidate>()
    private var inboundSequence = 0L
    private val inboundIds = LinkedHashSet<String>()

    init {
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions.builder(context.applicationContext)
                .setEnableInternalTracer(false)
                .createInitializationOptions()
        )
        factory = PeerConnectionFactory.builder()
            .setVideoEncoderFactory(DefaultVideoEncoderFactory(eglBase.eglBaseContext, true, true))
            .setVideoDecoderFactory(DefaultVideoDecoderFactory(eglBase.eglBaseContext))
            .createPeerConnectionFactory()

        videoSource = factory.createVideoSource(true)
        videoTrack = factory.createVideoTrack("remote-screen", videoSource)
        surfaceTextureHelper = SurfaceTextureHelper.create("RemoteScreenCapture", eglBase.eglBaseContext)
        capturer = ScreenCapturerAndroid(projectionData, object : MediaProjection.Callback() {
            override fun onStop() {
                status("MediaProjection stopped by Android")
                stop()
            }
        })
        capturer.initialize(surfaceTextureHelper, context.applicationContext, videoSource.capturerObserver)
        val size = captureSize(1280)
        capturer.startCapture(size.first, size.second, 30)

        val servers = listOf(
            PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer()
        )
        val config = PeerConnection.RTCConfiguration(servers).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE
            continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
            iceTransportsType = PeerConnection.IceTransportsType.ALL
        }
        peer = factory.createPeerConnection(config, observer())
            ?: error("PeerConnectionを作成できませんでした。")
        peer.addTrack(videoTrack, listOf("remote-screen"))
        dataChannel = peer.createDataChannel("remote-control-v1", DataChannel.Init())
        dataChannel.registerObserver(object : DataChannel.Observer {
            override fun onBufferedAmountChange(previousAmount: Long) = Unit
            override fun onStateChange() {
                status("DataChannel " + dataChannel.state().name.lowercase())
            }
            override fun onMessage(buffer: DataChannel.Buffer) {
                if (buffer.binary || buffer.data.remaining() > 16 * 1024) return
                val bytes = ByteArray(buffer.data.remaining())
                buffer.data.get(bytes)
                handleControl(String(bytes, Charsets.UTF_8))
            }
        })
    }

    fun createOffer() {
        peer.createOffer(object : SdpObserver {
            override fun onCreateSuccess(description: SessionDescription) {
                peer.setLocalDescription(object : SdpObserver {
                    override fun onSetSuccess() {
                        publishSignal(JSONObject()
                            .put("type", "offer")
                            .put("sessionId", sessionId)
                            .put("sdp", description.description))
                    }
                    override fun onSetFailure(error: String) = status("local SDP error: " + error)
                    override fun onCreateSuccess(description: SessionDescription) = Unit
                    override fun onCreateFailure(error: String) = Unit
                }, description)
            }
            override fun onSetSuccess() = Unit
            override fun onCreateFailure(error: String) = status("Offer creation failed: " + error)
            override fun onSetFailure(error: String) = Unit
        }, MediaConstraints())
    }

    fun handleSignal(signal: JSONObject) {
        if (signal.optString("sessionId") != sessionId) return
        when (signal.optString("type")) {
            "offer" -> {
                val sdp = signal.optString("sdp")
                if (sdp.isBlank() || containsRelay(sdp)) {
                    status("拒否: ICE restart offerにrelay candidate")
                    return
                }
                answerRemoteOffer(sdp)
            }
            "answer" -> {
                val sdp = signal.optString("sdp")
                if (sdp.isBlank() || containsRelay(sdp)) {
                    status("拒否: remote SDPにrelay candidate")
                    return
                }
                peer.setRemoteDescription(object : SdpObserver {
                    override fun onSetSuccess() {
                        remoteDescriptionSet = true
                        flushCandidates()
                        status("Remote SDP設定完了")
                    }
                    override fun onSetFailure(error: String) = status("Answer error: " + error)
                    override fun onCreateSuccess(description: SessionDescription) = Unit
                    override fun onCreateFailure(error: String) = Unit
                }, SessionDescription(SessionDescription.Type.ANSWER, sdp))
            }
            "candidate" -> {
                val sdp = signal.optString("candidate")
                if (sdp.isBlank() || isRelay(sdp)) {
                    status("拒否: relay ICE candidate")
                    return
                }
                val candidate = IceCandidate(
                    signal.optString("sdpMid"),
                    signal.optInt("sdpMLineIndex"),
                    sdp
                )
                if (remoteDescriptionSet) {
                    peer.addIceCandidate(candidate)
                } else if (pendingCandidates.size < 256) {
                    pendingCandidates.add(candidate)
                } else {
                    status("ICE候補が多すぎるため追加を拒否しました")
                }
            }
            "stop" -> stop()
        }
    }

    private fun answerRemoteOffer(sdp: String) {
        if (remoteOfferInProgress) return
        remoteOfferInProgress = true
        remoteDescriptionSet = false
        peer.setRemoteDescription(object : SdpObserver {
            override fun onSetSuccess() {
                remoteDescriptionSet = true
                flushCandidates()
                peer.createAnswer(object : SdpObserver {
                    override fun onCreateSuccess(answer: SessionDescription) {
                        peer.setLocalDescription(object : SdpObserver {
                            override fun onSetSuccess() {
                                remoteOfferInProgress = false
                                publishSignal(JSONObject()
                                    .put("type", "answer")
                                    .put("sessionId", sessionId)
                                    .put("sdp", answer.description))
                                status("ICE再交渉のAnswerを送信しました")
                            }
                            override fun onSetFailure(error: String) {
                                remoteOfferInProgress = false
                                status("ICE再交渉のLocal SDP失敗: " + error)
                            }
                            override fun onCreateSuccess(description: SessionDescription) = Unit
                            override fun onCreateFailure(error: String) = Unit
                        }, answer)
                    }
                    override fun onCreateFailure(error: String) {
                        remoteOfferInProgress = false
                        status("ICE再交渉のAnswer作成失敗: " + error)
                    }
                    override fun onSetSuccess() = Unit
                    override fun onSetFailure(error: String) {
                        remoteOfferInProgress = false
                        status("ICE再交渉のAnswer設定失敗: " + error)
                    }
                }, MediaConstraints())
            }
            override fun onSetFailure(error: String) {
                remoteOfferInProgress = false
                status("ICE再交渉のRemote Offer失敗: " + error)
            }
            override fun onCreateSuccess(description: SessionDescription) = Unit
            override fun onCreateFailure(error: String) = Unit
        }, SessionDescription(SessionDescription.Type.OFFER, sdp))
    }

    private fun flushCandidates() {
        pendingCandidates.forEach { peer.addIceCandidate(it) }
        pendingCandidates.clear()
    }

    private fun observer() = object : PeerConnection.Observer {
        override fun onSignalingChange(state: PeerConnection.SignalingState) = Unit
        override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {
            status("ICE " + state.name.lowercase())
        }
        override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
        override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) = Unit
        override fun onIceCandidate(candidate: IceCandidate) {
            if (isRelay(candidate.sdp)) {
                status("拒否: local relay candidate")
                return
            }
            publishSignal(JSONObject()
                .put("type", "candidate")
                .put("sessionId", sessionId)
                .put("sdpMid", candidate.sdpMid)
                .put("sdpMLineIndex", candidate.sdpMLineIndex)
                .put("candidate", candidate.sdp))
        }
        override fun onIceCandidatesRemoved(candidates: Array<IceCandidate>) = Unit
        override fun onAddStream(stream: org.webrtc.MediaStream) = Unit
        override fun onRemoveStream(stream: org.webrtc.MediaStream) = Unit
        override fun onDataChannel(channel: DataChannel) = Unit
        override fun onRenegotiationNeeded() = Unit
        override fun onAddTrack(receiver: RtpReceiver, mediaStreams: Array<org.webrtc.MediaStream>) = Unit
        override fun onTrack(transceiver: org.webrtc.RtpTransceiver) = Unit
        override fun onConnectionChange(state: PeerConnection.PeerConnectionState) {
            status("Peer " + state.name.lowercase())
        }
    }

    private fun handleControl(raw: String) {
        if (raw.toByteArray(Charsets.UTF_8).size > 16 * 1024) return
        val message = runCatching { JSONObject(raw) }.getOrNull() ?: return
        if (message.optInt("v") != 1 || message.optString("sessionId") != sessionId) return
        val id = message.optString("id")
        val sequence = message.optLong("seq", -1L)
        val issuedAt = message.optLong("issuedAt", 0L)
        val expiresAt = message.optLong("expiresAt", 0L)
        val now = System.currentTimeMillis()
        if (id.length !in 16..128 || sequence <= inboundSequence) return
        if (expiresAt <= now || issuedAt > now + 5_000 || expiresAt - issuedAt !in 1..30_000) return
        if (!inboundIds.add(id)) return
        inboundSequence = sequence
        if (inboundIds.size > 256) inboundIds.remove(inboundIds.first())

        val payload = message.optJSONObject("payload") ?: JSONObject()
        when (message.optString("type")) {
            "touch.tap" -> RemoteAccessibilityService.dispatchTap(
                payload.optDouble("x", -1.0).toFloat(),
                payload.optDouble("y", -1.0).toFloat(),
                payload.optLong("durationMs", 60L)
            )
            "touch.swipe" -> RemoteAccessibilityService.dispatchSwipe(
                payload.optDouble("x1", -1.0).toFloat(),
                payload.optDouble("y1", -1.0).toFloat(),
                payload.optDouble("x2", -1.0).toFloat(),
                payload.optDouble("y2", -1.0).toFloat(),
                payload.optLong("durationMs", 350L)
            )
            "touch.pinch" -> RemoteAccessibilityService.dispatchPinch(
                payload.optDouble("x1", -1.0).toFloat(),
                payload.optDouble("y1", -1.0).toFloat(),
                payload.optDouble("x2", -1.0).toFloat(),
                payload.optDouble("y2", -1.0).toFloat(),
                payload.optDouble("x1b", -1.0).toFloat(),
                payload.optDouble("y1b", -1.0).toFloat(),
                payload.optDouble("x2b", -1.0).toFloat(),
                payload.optDouble("y2b", -1.0).toFloat(),
                payload.optLong("durationMs", 350L)
            )
            "text.commit" -> {
                val text = payload.optString("text")
                if (text.length <= 2_000) RemoteInputMethodService.commitRemoteText(text)
            }
            "key.send" -> RemoteInputMethodService.sendRemoteKey(payload.optString("key"))
            "settings.quality" -> {
                val longSide = payload.optInt("longSide", 1280).coerceIn(480, 1920)
                val fps = payload.optInt("fps", 30).coerceIn(15, 60)
                val size = captureSize(longSide)
                runCatching { capturer.changeCaptureFormat(size.first, size.second, fps) }
            }
            "session.stop" -> stop()
        }
    }

    private fun publishSignal(data: JSONObject) {
        data.put("from", "device")
        try {
            sendSignal(data)
        } catch (error: Exception) {
            Log.e("RemoteRTC", "Unable to publish signaling", error)
        }
    }

    private fun captureSize(longSide: Int): Pair<Int, Int> {
        val manager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val bounds = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            manager.maximumWindowMetrics.bounds
        } else {
            @Suppress("DEPRECATION")
            val point = Point().also { manager.defaultDisplay.getRealSize(it) }
            Rect(0, 0, point.x, point.y)
        }
        val width = bounds.width().coerceAtLeast(2)
        val height = bounds.height().coerceAtLeast(2)
        val scale = minOf(1f, longSide.toFloat() / maxOf(width, height))
        fun even(number: Int) = (number / 2) * 2
        return even((width * scale).toInt()).coerceAtLeast(2) to even((height * scale).toInt()).coerceAtLeast(2)
    }

    fun stop() {
        if (!stopped.compareAndSet(false, true)) return
        runCatching { capturer.stopCapture() }
        runCatching { capturer.dispose() }
        runCatching { surfaceTextureHelper.dispose() }
        runCatching { dataChannel.close() }
        runCatching { peer.close() }
        runCatching { videoTrack.dispose() }
        runCatching { videoSource.dispose() }
        runCatching { factory.dispose() }
        runCatching { eglBase.release() }
        status("stopped")
    }

    private fun containsRelay(sdp: String) =
        sdp.lineSequence().any { it.startsWith("a=candidate:", true) && isRelay(it) }

    private fun isRelay(candidate: String) =
        Regex("(?:^|\\s)typ\\s+relay(?:\\s|$)", RegexOption.IGNORE_CASE).containsMatchIn(candidate)
}
