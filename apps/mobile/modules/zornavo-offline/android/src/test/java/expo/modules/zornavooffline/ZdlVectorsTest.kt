package expo.modules.zornavooffline

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

/** JS etaloni bilan bir xil test vektorlari: `modules/zornavo-offline/test-vectors/zdl2-vectors.json`. */
class ZdlVectorsTest {
  private val v: JSONObject = TestVectors.load()
  private val key = TestVectors.hex(v.getString("keyHex"))

  private fun vectors(): List<JSONObject> = v.getJSONArray("vectors").let { a -> (0 until a.length()).map { a.getJSONObject(it) } }

  private fun withFile(bytes: ByteArray, block: (File) -> Unit) {
    val f = File.createTempFile("zdl", ".zdl")
    try {
      f.writeBytes(bytes)
      block(f)
    } finally {
      f.delete()
    }
  }

  @Test
  fun decryptsEveryVectorAndRange() {
    for (vec in vectors()) {
      val plain = TestVectors.hex(vec.getString("plaintextHex"))
      withFile(TestVectors.hex(vec.getString("fileHex"))) { f ->
        ZdlReader(f, vec.getString("trackId"), key).use { r ->
          assertEquals(vec.getString("name"), plain.size.toLong(), r.plainLength)
          assertEquals(vec.getInt("chunkSize"), r.header.chunkSize)
          if (plain.isNotEmpty()) assertArrayEquals(vec.getString("name"), plain, r.readRangeBytes(0, plain.size - 1L))
          val ranges: JSONArray = vec.getJSONArray("ranges")
          for (i in 0 until ranges.length()) {
            val rr = ranges.getJSONObject(i)
            val header = if (rr.isNull("header")) null else rr.getString("header")
            val parsed = HttpRange.parse(header, plain.size.toLong())
            when (rr.getInt("status")) {
              416 -> assertEquals(RangeResult.Unsatisfiable, parsed)
              200 -> assertEquals(RangeResult.Full, parsed)
              206 -> {
                val p = parsed as RangeResult.Partial
                assertEquals(rr.getLong("start"), p.start)
                assertEquals(rr.getLong("end"), p.end)
                assertArrayEquals(TestVectors.hex(rr.getString("bodyHex")), r.readRangeBytes(p.start, p.end))
              }
            }
          }
        }
      }
    }
  }

  @Test
  fun rejectsNegativeVectors() {
    val neg = v.getJSONArray("negative")
    for (i in 0 until neg.length()) {
      val n = neg.getJSONObject(i)
      val base = vectors().first { it.getString("name") == n.getString("base") }
      var file = TestVectors.hex(base.getString("fileHex"))
      var trackId = base.getString("trackId")
      var k = key.copyOf()
      when (n.getString("mutation")) {
        "flipByte" -> file[n.getInt("offset")] = (file[n.getInt("offset")].toInt() xor 1).toByte()
        "truncate" -> file = file.copyOfRange(0, n.getInt("offset"))
        "wrongTrackId" -> trackId = "a3000000-0000-4000-8000-0000000000ff"
        "wrongKey" -> k[0] = (k[0].toInt() xor 0xff).toByte()
        "badMagic" -> file[0] = 1
      }
      val plain = TestVectors.hex(base.getString("plaintextHex"))
      val expected = n.getString("error")
      withFile(file) { f ->
        val code = try {
          ZdlReader(f, trackId, k).use { r ->
            if (n.has("okRange")) {
              val ok = n.getJSONArray("okRange")
              assertArrayEquals(n.getString("name"), plain.copyOfRange(ok.getInt(0), ok.getInt(1) + 1), r.readRangeBytes(ok.getLong(0), ok.getLong(1)))
            }
            val fr = n.getJSONArray("failRange")
            r.readRangeBytes(fr.getLong(0), fr.getLong(1))
          }
          "OK"
        } catch (e: ZdlException) {
          e.code
        }
        assertEquals(n.getString("name"), expected, code)
      }
    }
  }

  @Test
  fun rangeParsingMatchesJs() {
    val rp = v.getJSONArray("rangeParse")
    for (i in 0 until rp.length()) {
      val c = rp.getJSONObject(i)
      val header = if (c.isNull("header")) null else c.getString("header")
      val e = c.getJSONObject("expect")
      val got = HttpRange.parse(header, c.getLong("total"))
      val label = "range '$header' total=${c.getLong("total")}"
      when (e.getString("kind")) {
        "full" -> assertEquals(label, RangeResult.Full, got)
        "unsatisfiable" -> assertEquals(label, RangeResult.Unsatisfiable, got)
        "partial" -> assertEquals(label, RangeResult.Partial(e.getLong("start"), e.getLong("end")), got)
        else -> fail(label)
      }
    }
  }
}

object TestVectors {
  fun load(): JSONObject {
    val stream = TestVectors::class.java.classLoader!!.getResourceAsStream("zdl2-vectors.json")
      ?: throw IllegalStateException("zdl2-vectors.json not on the test classpath (see build.gradle sourceSets)")
    return JSONObject(stream.bufferedReader().readText())
  }

  fun hex(s: String): ByteArray = ByteArray(s.length / 2) { ((Character.digit(s[it * 2], 16) shl 4) + Character.digit(s[it * 2 + 1], 16)).toByte() }
}
