package expo.modules.zornavoringtone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RingtoneTargetsTest {
  @Test
  fun kindsMapToMediaStoreDirsAndRingtoneManagerTypes() {
    assertEquals("Ringtones/Zornavo/", RingtoneKind.from("ringtone").relativePath)
    assertEquals("Notifications/Zornavo/", RingtoneKind.from("notification").relativePath)
    assertEquals("Alarms/Zornavo/", RingtoneKind.from("alarm").relativePath)
    assertEquals(1, RingtoneKind.RINGTONE.ringtoneManagerType)
    assertEquals(2, RingtoneKind.NOTIFICATION.ringtoneManagerType)
    assertEquals(4, RingtoneKind.ALARM.ringtoneManagerType)
  }

  @Test(expected = IllegalArgumentException::class)
  fun unknownKindThrows() {
    RingtoneKind.from("sms")
  }

  @Test
  fun mimeAndNames() {
    assertEquals("audio/mpeg", RingtoneFiles.mimeFor("mp3"))
    assertEquals("audio/ogg", RingtoneFiles.mimeFor("OGG"))
    assertEquals("audio/mp4", RingtoneFiles.mimeFor("m4r"))
    assertTrue(RingtoneFiles.isAllowedMime("audio/mpeg"))
    assertFalse(RingtoneFiles.isAllowedMime("text/html"))
    assertEquals("Yalla Uchquduq.mp3", RingtoneFiles.displayName("Yalla / Uchquduq", "audio/mpeg"))
    assertEquals("a b.ogg", RingtoneFiles.displayName("a:*?b.ogg", "audio/ogg"))
    assertEquals("ringtone.mp3", RingtoneFiles.displayName("  \u0001 ", "audio/mpeg"))
    assertEquals(124, RingtoneFiles.displayName("x".repeat(300), "audio/mpeg").length)
  }
}
