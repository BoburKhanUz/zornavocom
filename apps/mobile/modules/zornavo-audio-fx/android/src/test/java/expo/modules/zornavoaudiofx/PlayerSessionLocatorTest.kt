package expo.modules.zornavoaudiofx

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// RNTP / KotlinAudio tuzilishini takrorlovchi soxta sinflar (maydon nomlari va ko'rinishi bir xil).
interface FakeExoPlayer { fun getAudioSessionId(): Int }
class FakeExo(private val id: Int) : FakeExoPlayer { override fun getAudioSessionId() = id }
abstract class FakeBaseAudioPlayer(id: Int) { protected val exoPlayer: FakeExoPlayer = FakeExo(id) }
class FakeQueuedAudioPlayer(id: Int) : FakeBaseAudioPlayer(id)
class FakeMusicService(id: Int) { private lateinit var player: FakeQueuedAudioPlayer; init { player = FakeQueuedAudioPlayer(id) } }
class FakeMusicModule(svc: FakeMusicService?) { private lateinit var musicService: FakeMusicService; init { if (svc != null) musicService = svc } }
class FakeReactContext(private val module: Any) {
  @Suppress("unused")
  fun <T> getNativeModule(cls: Class<T>): T? = if (cls.isInstance(module)) cls.cast(module) else null
}

class PlayerSessionLocatorTest {
  @Test
  fun walksRntpStructureToExoPlayerSessionId() {
    val module = FakeMusicModule(FakeMusicService(4242))
    assertEquals(4242, PlayerSessionLocator.sessionIdFrom(module))
  }

  @Test
  fun returnsZeroWhenServiceNotBoundYet() {
    assertEquals(0, PlayerSessionLocator.sessionIdFrom(FakeMusicModule(null)))
    assertEquals(0, PlayerSessionLocator.sessionIdFrom(null))
    assertEquals(0, PlayerSessionLocator.sessionIdFrom(Any()))
  }

  @Test
  fun findsModuleThroughGetNativeModule() {
    val module = FakeMusicModule(FakeMusicService(7))
    val ctx = FakeReactContext(module)
    val found = PlayerSessionLocator.findModule(ctx, FakeMusicModule::class.java.name)
    assertEquals(7, PlayerSessionLocator.sessionIdFrom(found))
    assertNull(PlayerSessionLocator.findModule(ctx, "com.example.Missing"))
    assertNull(PlayerSessionLocator.findModule(null))
  }

  @Test
  fun mapsPresetToDeviceBands() {
    val presetHz = intArrayOf(60, 230, 910, 3600, 14000)
    val bass = doubleArrayOf(6.0, 4.0, 0.0, -1.0, 0.0)
    // Standart 5 polosa — aynan preset qiymatlari.
    assertArrayEquals(intArrayOf(600, 400, 0, -100, 0), EqMapping.levelsMb(presetHz, bass, presetHz, -1500, 1500))
    // Diapazon bilan kesish.
    assertArrayEquals(intArrayOf(300, 300, 0, -100, 0), EqMapping.levelsMb(presetHz, bass, presetHz, -300, 300))
    // Boshqa polosalar: interpolyatsiya (log), chetlarda kesish.
    val got = EqMapping.levelsMb(presetHz, bass, intArrayOf(30, 120, 20000), -1500, 1500)
    assertEquals(600, got[0])
    assertEquals(0, got[2])
    assertEquals(true, got[1] in 401..599)
  }
}
