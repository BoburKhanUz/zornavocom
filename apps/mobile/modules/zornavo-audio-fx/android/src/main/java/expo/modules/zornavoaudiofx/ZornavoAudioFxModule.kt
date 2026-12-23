package expo.modules.zornavoaudiofx

import android.media.audiofx.Equalizer
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AudioFxException(code: String, message: String) : CodedException(code, message, null)

/**
 * Mobil ekvalayzer (Android): `android.media.audiofx.Equalizer` react-native-track-player ExoPlayer'ining audio
 * sessiyasiga ulanadi (`PlayerSessionLocator`). Polosalar soni va chastotalari qurilmaga bog'liq (odatda 5:
 * 60/230/910/3600/14000 Hz — web presetlari bilan bir xil), JS presetni `levelsMb` bilan moslaydi.
 */
class ZornavoAudioFxModule : Module() {
  private var eq: Equalizer? = null
  private var eqSession = 0

  override fun definition() = ModuleDefinition {
    Name("ZornavoAudioFx")

    Function("getPlayerAudioSessionId") {
      PlayerSessionLocator.sessionIdFrom(PlayerSessionLocator.findModule(appContext.reactContext))
    }

    Function("getEqualizerInfo") { sessionId: Int ->
      val e = obtain(sessionId)
      val n = e.numberOfBands.toInt()
      val range = e.bandLevelRange
      mapOf(
        "bands" to n,
        // getCenterFreq — milliHertz
        "centersHz" to (0 until n).map { e.getCenterFreq(it.toShort()) / 1000 },
        "minLevelMb" to range[0].toInt(),
        "maxLevelMb" to range[1].toInt(),
      )
    }

    Function("setEqualizer") { sessionId: Int, enabled: Boolean, levelsMb: List<Int> ->
      if (!enabled) {
        release()
        return@Function false
      }
      val e = obtain(sessionId)
      val n = e.numberOfBands.toInt()
      val range = e.bandLevelRange
      for (i in 0 until minOf(n, levelsMb.size)) {
        e.setBandLevel(i.toShort(), levelsMb[i].coerceIn(range[0].toInt(), range[1].toInt()).toShort())
      }
      e.enabled = true
      true
    }

    Function("release") {
      release()
    }

    OnDestroy {
      release()
    }
  }

  private fun obtain(sessionId: Int): Equalizer {
    if (sessionId <= 0) throw AudioFxException("ERR_NO_SESSION", "Player audio session is not available")
    eq?.let { if (eqSession == sessionId) return it }
    release()
    return try {
      Equalizer(0, sessionId).also {
        eq = it
        eqSession = sessionId
      }
    } catch (t: Throwable) {
      throw AudioFxException("ERR_EQ_UNSUPPORTED", t.message ?: "Equalizer not supported")
    }
  }

  private fun release() {
    try {
      eq?.release()
    } catch (_: Throwable) {
    }
    eq = null
    eqSession = 0
  }
}
