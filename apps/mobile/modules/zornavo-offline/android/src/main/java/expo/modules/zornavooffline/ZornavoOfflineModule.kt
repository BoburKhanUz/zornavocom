package expo.modules.zornavooffline

import android.net.Uri
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class OfflineDecryptException(code: String, message: String) : CodedException(code, message, null)

/**
 * `ZornavoOffline` Expo moduli: shifrlangan offline fayllarni (ZDL2) ochiq matnni diskka yozmasdan ijro etish.
 * Butun mantiq JVM-sof sinflarda (`ZdlCipher`, `HttpRange`, `LoopbackServer`) — bu yerda faqat JS bog'lamasi.
 * JS: `modules/zornavo-offline/index.ts`.
 */
class ZornavoOfflineModule : Module() {
  private val server = LoopbackServer()

  override fun definition() = ModuleDefinition {
    Name("ZornavoOffline")

    Constant("formatVersion") { 2 }

    AsyncFunction("register") { fileUri: String, trackId: String, keyBase64: String, expiresAtMs: Double ->
      val path = if (fileUri.startsWith("file:")) Uri.parse(fileUri).path else fileUri
      if (path.isNullOrEmpty()) throw OfflineDecryptException("ERR_OFFLINE_PATH", "Invalid file uri")
      val key = Base64.decode(keyBase64, Base64.NO_WRAP)
      try {
        server.register(File(path), trackId, key, expiresAtMs.toLong())
      } catch (e: ZdlException) {
        throw OfflineDecryptException("ERR_${e.code}", e.code)
      } finally {
        key.fill(0)
      }
    }

    Function("unregister") { urlOrHandle: String ->
      server.unregister(urlOrHandle)
    }

    Function("unregisterAll") {
      server.unregisterAll()
    }

    Function("stop") {
      server.stop()
    }

    Function("isRunning") {
      server.isRunning
    }

    OnDestroy {
      server.stop()
    }
  }
}
