package expo.modules.zornavoaudiofx

import java.lang.reflect.Field
import java.lang.reflect.Method

/**
 * react-native-track-player (4.1.x) ExoPlayer'ining audio session ID'sini topish — kutubxonani o'zgartirmasdan.
 *
 * Yo'l: `TrackPlayerModule` (MusicModule) → `musicService` (MusicService) → `player` (KotlinAudio QueuedAudioPlayer)
 *       → `exoPlayer` (BaseAudioPlayer, `protected val`) → `getAudioSessionId()`.
 * RNTP bu qiymatni JS'ga bermaydi; patch-package faqat RNTP'ning o'zini o'zgartira oladi, `exoPlayer` esa maven'dan
 * keladigan KotlinAudio ichida — shuning uchun refleksiya (har bir qadam ixtiyoriy: maydon yoki getter, ota sinflar
 * ham qidiriladi). RNTP/KotlinAudio versiyasi o'zgarib yo'l topilmasa — 0 (EQ "mavjud emas" deb ko'rsatiladi,
 * ilova ishlashda davom etadi). Versiya yangilanganda `docs/MOBILE-NATIVE.md` dagi tekshiruv ro'yxati.
 */
object PlayerSessionLocator {
  const val RNTP_MODULE_CLASS = "com.doublesymmetry.trackplayer.module.MusicModule"
  val PATH = listOf("musicService", "player", "exoPlayer")

  /** `reactContext.getNativeModule(Class)` (bridgeless va bridge rejimlarida bor) — refleksiya bilan. */
  fun findModule(reactContext: Any?, className: String = RNTP_MODULE_CLASS): Any? {
    if (reactContext == null) return null
    return try {
      val cls = Class.forName(className, false, reactContext.javaClass.classLoader)
      val m = findMethod(reactContext.javaClass, "getNativeModule", Class::class.java) ?: return null
      m.invoke(reactContext, cls)
    } catch (_: Throwable) {
      null
    }
  }

  /** Obyektdan `PATH` bo'yicha ExoPlayer'gacha boradi va `getAudioSessionId()` ni chaqiradi. Topilmasa — 0. */
  fun sessionIdFrom(module: Any?, path: List<String> = PATH): Int {
    var cur: Any? = module
    for (name in path) {
      cur = cur?.let { read(it, name) } ?: return 0
    }
    return try {
      val m = findMethod(cur!!.javaClass, "getAudioSessionId") ?: return 0
      (m.invoke(cur) as? Int)?.takeIf { it > 0 } ?: 0
    } catch (_: Throwable) {
      0
    }
  }

  internal fun read(obj: Any, name: String): Any? {
    try {
      findField(obj.javaClass, name)?.let { return it.get(obj) }
    } catch (_: Throwable) {
      // lateinit hali o'rnatilmagan yoki kirish taqiqlangan — getter'ni sinab ko'ramiz.
    }
    return try {
      findMethod(obj.javaClass, "get" + name.replaceFirstChar { it.uppercase() })?.invoke(obj)
    } catch (_: Throwable) {
      null
    }
  }

  private fun findField(start: Class<*>, name: String): Field? {
    var c: Class<*>? = start
    while (c != null) {
      try {
        return c.getDeclaredField(name).apply { isAccessible = true }
      } catch (_: NoSuchFieldException) {
        c = c.superclass
      }
    }
    return null
  }

  private fun findMethod(start: Class<*>, name: String, vararg params: Class<*>): Method? {
    var c: Class<*>? = start
    while (c != null) {
      try {
        return c.getDeclaredMethod(name, *params).apply { isAccessible = true }
      } catch (_: NoSuchMethodException) {
        c = c.superclass
      }
    }
    for (i in start.interfaces) {
      try {
        return i.getMethod(name, *params)
      } catch (_: NoSuchMethodException) {
      }
    }
    return null
  }
}

/** Preset (dB) → qurilma polosalari (millibel): log-chastota bo'yicha chiziqli interpolyatsiya, chegaralarda kesish. */
object EqMapping {
  fun levelsMb(presetHz: IntArray, presetDb: DoubleArray, deviceCentersHz: IntArray, minMb: Int, maxMb: Int): IntArray {
    require(presetHz.size == presetDb.size && presetHz.isNotEmpty())
    return IntArray(deviceCentersHz.size) { i ->
      val f = deviceCentersHz[i].coerceAtLeast(1).toDouble()
      val db = when {
        f <= presetHz.first() -> presetDb.first()
        f >= presetHz.last() -> presetDb.last()
        else -> {
          var k = 0
          while (presetHz[k + 1] < f) k++
          val x0 = Math.log(presetHz[k].toDouble())
          val x1 = Math.log(presetHz[k + 1].toDouble())
          val t = (Math.log(f) - x0) / (x1 - x0)
          presetDb[k] + t * (presetDb[k + 1] - presetDb[k])
        }
      }
      Math.round(db * 100).toInt().coerceIn(minMb, maxMb)
    }
  }
}
