package expo.modules.zornavoringtone

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream

class RingtoneException(code: String, message: String) : CodedException(code, message, null)

/**
 * "Rington qilib o'rnatish" (faqat Android):
 *  1. `saveToMediaStore` — yuklab olingan faylni (mp3/ogg) tizim rington ro'yxatiga yozadi:
 *     Android 10+ — MediaStore `RELATIVE_PATH = Ringtones|Notifications|Alarms/Zornavo/`, `IS_PENDING` bilan (scoped
 *     storage, ruxsat talab qilinmaydi); Android 7–9 — umumiy papkaga fayl + MediaStore yozuvi (`WRITE_EXTERNAL_STORAGE`,
 *     JS `PermissionsAndroid` bilan so'raydi).
 *  2. `setDefault` — `RingtoneManager.setActualDefaultRingtoneUri`; `Settings.System.canWrite` talab qiladi.
 *     Ruxsat yo'q bo'lsa JS `openWriteSettings` bilan tizim oynasini (`ACTION_MANAGE_WRITE_SETTINGS`) ochadi.
 * iOS'da ilovalar rington o'rnata olmaydi — JS yo'riqnoma + m4r ulashish oynasini ko'rsatadi.
 */
class ZornavoRingtoneModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ZornavoRingtone")

    Function("canWriteSettings") {
      Settings.System.canWrite(context)
    }

    Function("openWriteSettings") {
      val intent = Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:${context.packageName}"))
      val activity = appContext.currentActivity
      if (activity != null) {
        activity.startActivity(intent)
      } else {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }

    AsyncFunction("saveToMediaStore") { fileUri: String, title: String, mimeType: String, kindId: String ->
      val kind = try {
        RingtoneKind.from(kindId)
      } catch (e: IllegalArgumentException) {
        throw RingtoneException("ERR_RINGTONE_KIND", e.message ?: kindId)
      }
      if (!RingtoneFiles.isAllowedMime(mimeType)) throw RingtoneException("ERR_RINGTONE_FORMAT", mimeType)
      val path = if (fileUri.startsWith("file:")) Uri.parse(fileUri).path else fileUri
      val src = File(path ?: "")
      if (!src.isFile) throw RingtoneException("ERR_RINGTONE_FILE", "File not found")
      val name = RingtoneFiles.displayName(title, mimeType)
      val uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) saveScoped(src, name, title, mimeType, kind) else saveLegacy(src, name, title, mimeType, kind)
      uri.toString()
    }

    AsyncFunction("setDefault") { contentUri: String, kindId: String ->
      val kind = try {
        RingtoneKind.from(kindId)
      } catch (e: IllegalArgumentException) {
        throw RingtoneException("ERR_RINGTONE_KIND", e.message ?: kindId)
      }
      if (!Settings.System.canWrite(context)) throw RingtoneException("ERR_WRITE_SETTINGS", "WRITE_SETTINGS not granted")
      RingtoneManager.setActualDefaultRingtoneUri(context, kind.ringtoneManagerType, Uri.parse(contentUri))
      true
    }
  }

  private fun flags(values: ContentValues, kind: RingtoneKind) {
    values.put(MediaStore.Audio.AudioColumns.IS_RINGTONE, kind == RingtoneKind.RINGTONE)
    values.put(MediaStore.Audio.AudioColumns.IS_NOTIFICATION, kind == RingtoneKind.NOTIFICATION)
    values.put(MediaStore.Audio.AudioColumns.IS_ALARM, kind == RingtoneKind.ALARM)
    values.put(MediaStore.Audio.AudioColumns.IS_MUSIC, false)
  }

  /** Android 10+: scoped storage — ilova o'z yozuvini ruxsatsiz yaratadi. */
  private fun saveScoped(src: File, name: String, title: String, mime: String, kind: RingtoneKind): Uri {
    val resolver = context.contentResolver
    val collection = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    // Shu ilova avval yozgan nusxa (qayta o'rnatish) — almashtiramiz; begona yozuvni o'chirib bo'lmasa MediaStore nomni o'zi o'zgartiradi.
    try {
      resolver.delete(
        collection,
        "${MediaStore.MediaColumns.DISPLAY_NAME}=? AND ${MediaStore.MediaColumns.RELATIVE_PATH}=?",
        arrayOf(name, kind.relativePath),
      )
    } catch (_: SecurityException) {
    }
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, name)
      put(MediaStore.MediaColumns.TITLE, title)
      put(MediaStore.MediaColumns.MIME_TYPE, mime)
      put(MediaStore.MediaColumns.RELATIVE_PATH, kind.relativePath)
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    flags(values, kind)
    val uri = resolver.insert(collection, values) ?: throw RingtoneException("ERR_RINGTONE_SAVE", "MediaStore insert failed")
    try {
      resolver.openOutputStream(uri)?.use { out -> FileInputStream(src).use { it.copyTo(out) } }
        ?: throw RingtoneException("ERR_RINGTONE_SAVE", "Cannot open output stream")
      val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
      resolver.update(uri, done, null, null)
    } catch (e: Exception) {
      resolver.delete(uri, null, null)
      if (e is RingtoneException) throw e
      throw RingtoneException("ERR_RINGTONE_SAVE", e.message ?: "copy failed")
    }
    return uri
  }

  /** Android 7–9: umumiy papkaga fayl + MediaStore yozuvi (`WRITE_EXTERNAL_STORAGE` kerak). */
  @Suppress("DEPRECATION")
  private fun saveLegacy(src: File, name: String, title: String, mime: String, kind: RingtoneKind): Uri {
    if (context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
      throw RingtoneException("ERR_STORAGE_PERMISSION", "WRITE_EXTERNAL_STORAGE not granted")
    }
    val dir = File(Environment.getExternalStoragePublicDirectory(kind.publicDir), RingtoneKind.SUBDIR)
    if (!dir.isDirectory && !dir.mkdirs()) throw RingtoneException("ERR_RINGTONE_SAVE", "Cannot create directory")
    val dest = File(dir, name)
    src.copyTo(dest, overwrite = true)
    val resolver = context.contentResolver
    val collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    resolver.delete(collection, "${MediaStore.MediaColumns.DATA}=?", arrayOf(dest.absolutePath))
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DATA, dest.absolutePath)
      put(MediaStore.MediaColumns.TITLE, title)
      put(MediaStore.MediaColumns.DISPLAY_NAME, name)
      put(MediaStore.MediaColumns.MIME_TYPE, mime)
      put(MediaStore.MediaColumns.SIZE, dest.length())
    }
    flags(values, kind)
    return resolver.insert(collection, values) ?: throw RingtoneException("ERR_RINGTONE_SAVE", "MediaStore insert failed")
  }
}
