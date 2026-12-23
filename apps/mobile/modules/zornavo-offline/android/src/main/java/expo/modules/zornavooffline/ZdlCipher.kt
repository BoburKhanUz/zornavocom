package expo.modules.zornavooffline

import java.io.Closeable
import java.io.File
import java.io.RandomAccessFile
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * ZDL2 (chunk'li AES-256-GCM) o'quvchisi. Format va test vektorlari: `modules/zornavo-offline/src/zdl.ts`,
 * `test-vectors/zdl2-vectors.json`. Faqat JVM API (javax.crypto, RandomAccessFile) — Android'ga bog'liq emas,
 * shuning uchun oddiy JVM unit testlarida ham ishlaydi.
 *
 * Ochiq matn diskka yozilmaydi: so'ralgan oraliqqa kerak bo'lgan chunk'lar xotirada ochiladi va darhol
 * oqimga beriladi. Oxirgi ochilgan chunk keshda turadi (ketma-ket o'qishda qayta ochmaslik uchun), `close()` da
 * nol bilan tozalanadi.
 */
class ZdlException(val code: String) : Exception(code)

class ZdlHeader(val chunkSize: Int, val plainLength: Long, val noncePrefix: ByteArray, val raw: ByteArray) {
  val chunkCount: Long get() = if (plainLength == 0L) 0 else (plainLength + chunkSize - 1) / chunkSize
  val encryptedLength: Long get() = HEADER_LEN + plainLength + TAG_LEN * chunkCount

  companion object {
    const val HEADER_LEN = 32
    const val TAG_LEN = 16
    const val MIN_CHUNK = 16
    const val MAX_CHUNK = 4 * 1024 * 1024
    private val MAGIC = byteArrayOf(0x5A, 0x44, 0x4C, 0x32)

    fun parse(raw: ByteArray): ZdlHeader {
      if (raw.size < HEADER_LEN) throw ZdlException("ZDL_FORMAT")
      for (i in 0 until 4) if (raw[i] != MAGIC[i]) throw ZdlException("ZDL_FORMAT")
      if (raw[4].toInt() != 2) throw ZdlException("ZDL_FORMAT")
      for (i in intArrayOf(5, 6, 7, 28, 29, 30, 31)) if (raw[i].toInt() != 0) throw ZdlException("ZDL_FORMAT")
      val chunk = readU32(raw, 8)
      val plain = (readU32(raw, 12) shl 32) or readU32(raw, 16)
      if (chunk < MIN_CHUNK || chunk > MAX_CHUNK || plain < 0 || plain > (1L shl 53)) throw ZdlException("ZDL_FORMAT")
      return ZdlHeader(chunk.toInt(), plain, raw.copyOfRange(20, 28), raw.copyOfRange(0, HEADER_LEN))
    }

    private fun readU32(b: ByteArray, o: Int): Long =
      ((b[o].toLong() and 0xFF) shl 24) or ((b[o + 1].toLong() and 0xFF) shl 16) or
        ((b[o + 2].toLong() and 0xFF) shl 8) or (b[o + 3].toLong() and 0xFF)
  }
}

object ZdlCrypto {
  fun nonce(prefix: ByteArray, index: Long): ByteArray {
    val n = ByteArray(12)
    System.arraycopy(prefix, 0, n, 0, 8)
    putU32(n, 8, index)
    return n
  }

  fun aad(trackId: String, header: ByteArray, index: Long): ByteArray {
    val id = trackId.toByteArray(Charsets.UTF_8)
    val out = ByteArray(id.size + 1 + ZdlHeader.HEADER_LEN + 4)
    System.arraycopy(id, 0, out, 0, id.size)
    out[id.size] = 0
    System.arraycopy(header, 0, out, id.size + 1, ZdlHeader.HEADER_LEN)
    putU32(out, id.size + 1 + ZdlHeader.HEADER_LEN, index)
    return out
  }

  fun openChunk(key: ByteArray, header: ZdlHeader, trackId: String, index: Long, sealed: ByteArray): ByteArray {
    if (key.size != 32) throw ZdlException("ZDL_FORMAT")
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce(header.noncePrefix, index)))
    cipher.updateAAD(aad(trackId, header.raw, index))
    return try {
      cipher.doFinal(sealed)
    } catch (e: AEADBadTagException) {
      throw ZdlException("ZDL_AUTH")
    } catch (e: javax.crypto.BadPaddingException) {
      throw ZdlException("ZDL_AUTH")
    }
  }

  private fun putU32(b: ByteArray, o: Int, v: Long) {
    b[o] = ((v ushr 24) and 0xFF).toByte()
    b[o + 1] = ((v ushr 16) and 0xFF).toByte()
    b[o + 2] = ((v ushr 8) and 0xFF).toByte()
    b[o + 3] = (v and 0xFF).toByte()
  }
}

/** Bitta shifrlangan fayl ustidan tasodifiy kirishli o'quvchi (bitta ulanish/oqim uchun; thread-safe emas). */
class ZdlReader(file: File, private val trackId: String, key: ByteArray) : Closeable {
  private val raf = RandomAccessFile(file, "r")
  private val key = key.copyOf()
  val header: ZdlHeader
  private var cachedIndex = -1L
  private var cached: ByteArray? = null

  init {
    try {
      val raw = ByteArray(ZdlHeader.HEADER_LEN)
      if (raf.length() < ZdlHeader.HEADER_LEN) throw ZdlException("ZDL_FORMAT")
      raf.readFully(raw)
      header = ZdlHeader.parse(raw)
      if (raf.length() != header.encryptedLength) throw ZdlException("ZDL_FORMAT")
    } catch (e: Exception) {
      close()
      throw e
    }
  }

  val plainLength: Long get() = header.plainLength

  fun chunk(index: Long): ByteArray {
    if (index == cachedIndex) cached?.let { return it }
    if (index < 0 || index >= header.chunkCount) throw ZdlException("ZDL_RANGE")
    val plainLen = minOf(header.chunkSize.toLong(), header.plainLength - index * header.chunkSize).toInt()
    val sealed = ByteArray(plainLen + ZdlHeader.TAG_LEN)
    raf.seek(ZdlHeader.HEADER_LEN + index * (header.chunkSize + ZdlHeader.TAG_LEN))
    raf.readFully(sealed)
    val plain = ZdlCrypto.openChunk(key, header, trackId, index, sealed)
    cached?.fill(0)
    cached = plain
    cachedIndex = index
    return plain
  }

  /** [start, endInclusive] oralig'ini `sink` ga beradi (chunk bo'laklari bilan). */
  fun readRange(start: Long, endInclusive: Long, sink: (ByteArray, Int, Int) -> Unit) {
    if (start < 0 || endInclusive < start || endInclusive >= header.plainLength) throw ZdlException("ZDL_RANGE")
    val cs = header.chunkSize.toLong()
    var i = start / cs
    val last = endInclusive / cs
    while (i <= last) {
      val plain = chunk(i)
      val base = i * cs
      val from = (maxOf(start, base) - base).toInt()
      val to = (minOf(endInclusive + 1, base + plain.size) - base).toInt()
      sink(plain, from, to - from)
      i++
    }
  }

  fun readRangeBytes(start: Long, endInclusive: Long): ByteArray {
    val out = java.io.ByteArrayOutputStream((endInclusive - start + 1).toInt())
    readRange(start, endInclusive) { b, o, l -> out.write(b, o, l) }
    return out.toByteArray()
  }

  override fun close() {
    cached?.fill(0)
    cached = null
    key.fill(0)
    try {
      raf.close()
    } catch (_: Exception) {
    }
  }
}
