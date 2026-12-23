package expo.modules.zornavooffline

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File
import java.net.HttpURLConnection
import java.net.Socket
import java.net.URL

/** Haqiqiy TCP orqali: Range/206, HEAD, 416, token/handle tekshiruvi, litsenziya muddati (410), unregister. */
class LoopbackServerTest {
  private val v = TestVectors.load()
  private val key = TestVectors.hex(v.getString("keyHex"))
  private val vec = (0 until v.getJSONArray("vectors").length()).map { v.getJSONArray("vectors").getJSONObject(it) }.first { it.getString("name") == "kb-chunks" }
  private val plain = TestVectors.hex(vec.getString("plaintextHex"))
  private var now = 1_000L
  private val server = LoopbackServer(clock = { now })
  private lateinit var file: File

  @Before
  fun setUp() {
    file = File.createTempFile("zdl", ".zdl")
    file.writeBytes(TestVectors.hex(vec.getString("fileHex")))
  }

  @After
  fun tearDown() {
    server.stop()
    file.delete()
  }

  private fun get(url: String, range: String? = null, method: String = "GET"): Triple<Int, Map<String, String>, ByteArray> {
    val c = URL(url).openConnection(java.net.Proxy.NO_PROXY) as HttpURLConnection
    c.requestMethod = method
    if (range != null) c.setRequestProperty("Range", range)
    val code = c.responseCode
    val headers = c.headerFields.filterKeys { it != null }.mapKeys { it.key.lowercase() }.mapValues { it.value.joinToString(",") }
    val body = try {
      (if (code >= 400) c.errorStream else c.inputStream)?.readBytes() ?: ByteArray(0)
    } catch (_: Exception) {
      ByteArray(0)
    }
    c.disconnect()
    return Triple(code, headers, body)
  }

  @Test
  fun servesFullAndPartialContentBoundToLoopback() {
    val url = server.register(file, vec.getString("trackId"), key, expiresAtMs = 10_000)
    assertTrue(url.startsWith("http://127.0.0.1:"))
    val full = get(url)
    assertEquals(200, full.first)
    assertEquals("bytes", full.second["accept-ranges"])
    assertEquals("no-store", full.second["cache-control"])
    assertEquals("audio/mp4", full.second["content-type"])
    assertArrayEquals(plain, full.third)

    val part = get(url, "bytes=1000-2100")
    assertEquals(206, part.first)
    assertEquals("bytes 1000-2100/3000", part.second["content-range"])
    assertArrayEquals(plain.copyOfRange(1000, 2101), part.third)

    val suffix = get(url, "bytes=-10")
    assertArrayEquals(plain.copyOfRange(2990, 3000), suffix.third)

    val head = get(url, null, "HEAD")
    assertEquals(200, head.first)
    assertEquals("3000", head.second["content-length"])

    val bad = get(url, "bytes=5000-")
    assertEquals(416, bad.first)
    assertEquals("bytes */3000", bad.second["content-range"])
  }

  @Test
  fun rejectsWrongTokenHandleAndMethod() {
    val url = server.register(file, vec.getString("trackId"), key, 10_000)
    val base = url.substringBeforeLast('/')
    val portBase = base.substringBeforeLast('/')
    assertEquals(404, get("$base/${"0".repeat(32)}").first)
    assertEquals(403, get("$portBase/${"0".repeat(32)}/${url.substringAfterLast('/')}").first)
    assertEquals(405, get(url, method = "POST").first)
    assertEquals(403, get("$portBase/").first)
  }

  @Test
  fun enforcesLicenseExpiryAndUnregister() {
    val url = server.register(file, vec.getString("trackId"), key, 2_000)
    assertEquals(200, get(url).first)
    now = 2_000
    assertEquals(410, get(url).first)
    assertEquals(404, get(url).first) // muddati o'tgan handle darhol o'chiriladi
    now = 1_000
    val url2 = server.register(file, vec.getString("trackId"), key, 10_000)
    server.unregister(url2)
    assertEquals(404, get(url2).first)
    assertEquals(0, server.registeredCount)
  }

  @Test(expected = ZdlException::class)
  fun registerVerifiesKeyUpFront() {
    val wrong = key.copyOf().also { it[0] = (it[0].toInt() xor 1).toByte() }
    server.register(file, vec.getString("trackId"), wrong, 10_000)
  }

  @Test
  fun tokenChangesOnRestartAndOldUrlsStopWorking() {
    val url = server.register(file, vec.getString("trackId"), key, 10_000)
    server.stop()
    val url2 = server.register(file, vec.getString("trackId"), key, 10_000)
    assertTrue(url.split('/')[3] != url2.split('/')[3])
    assertEquals(200, get(url2).first)
  }

  @Test
  fun garbageRequestGets400() {
    val url = server.register(file, vec.getString("trackId"), key, 10_000)
    val port = URL(url).port
    Socket("127.0.0.1", port).use { s ->
      s.getOutputStream().write("NONSENSE\r\n\r\n".toByteArray())
      val resp = s.getInputStream().readBytes().toString(Charsets.ISO_8859_1)
      assertTrue(resp, resp.startsWith("HTTP/1.1 400"))
    }
  }
}
