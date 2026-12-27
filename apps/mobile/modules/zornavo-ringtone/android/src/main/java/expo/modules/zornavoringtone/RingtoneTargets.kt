package expo.modules.zornavoringtone

/**
 * Rington turlari, MediaStore papkalari va fayl nomlari — Android API'siz sof mantiq (JVM unit testlari bilan).
 * Papka nomlari `Environment.DIRECTORY_RINGTONES/NOTIFICATIONS/ALARMS` qiymatlari bilan bir xil.
 */
enum class RingtoneKind(val id: String, val publicDir: String, val ringtoneManagerType: Int) {
  // RingtoneManager.TYPE_RINGTONE = 1, TYPE_NOTIFICATION = 2, TYPE_ALARM = 4
  RINGTONE("ringtone", "Ringtones", 1),
  NOTIFICATION("notification", "Notifications", 2),
  ALARM("alarm", "Alarms", 4);

  /** MediaStore `RELATIVE_PATH` (Android 10+), oxirida `/` bilan. */
  val relativePath: String get() = "$publicDir/$SUBDIR/"

  companion object {
    const val SUBDIR = "Zornavo"

    fun from(id: String): RingtoneKind = values().firstOrNull { it.id == id } ?: throw IllegalArgumentException("Unknown ringtone kind: $id")
  }
}

object RingtoneFiles {
  private val ALLOWED_MIME = setOf("audio/mpeg", "audio/ogg", "audio/mp4", "audio/x-m4r")

  fun mimeFor(format: String): String = when (format.lowercase()) {
    "mp3" -> "audio/mpeg"
    "ogg" -> "audio/ogg"
    "m4r", "m4a" -> "audio/mp4"
    else -> throw IllegalArgumentException("Unsupported ringtone format: $format")
  }

  fun extensionFor(mime: String): String = when (mime) {
    "audio/mpeg" -> "mp3"
    "audio/ogg" -> "ogg"
    else -> "m4a"
  }

  fun isAllowedMime(mime: String) = mime in ALLOWED_MIME

  /** Fayl tizimi uchun xavfsiz nom (JS `safeFileName` bilan bir xil qoida) + kengaytma. */
  fun displayName(title: String, mime: String): String {
    val base = title.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]+"), " ").replace(Regex("\\s+"), " ").trim().take(120).ifEmpty { "ringtone" }
    val ext = extensionFor(mime)
    return if (base.lowercase().endsWith(".$ext")) base else "$base.$ext"
  }
}
