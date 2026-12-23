package expo.modules.zornavooffline

import java.io.BufferedOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * Offline ijro uchun loopback HTTP server (faqat 127.0.0.1, tasodifiy port, sessiya tokeni).
 *
 * Nega loopback: react-native-track-player 4.x (KotlinAudio/ExoPlayer) faqat URL qabul qiladi va o'z DataSource'ini
 * o'zi tanlaydi (http → DefaultHttpDataSource, file/content → DefaultDataSource) — maxsus DataSource berish uchun
 * kutubxonani fork qilish kerak bo'lardi. Loopback server bilan pleyer oddiy `http://127.0.0.1:<port>/...` ni o'ynaydi,
 * server esa `.zdl` faylning so'ralgan bayt oralig'ini xotirada ochib beradi (Range/206, seek ishlaydi).
 * Ochiq matn hech qachon diskka yozilmaydi. iOS (Swift) da xuddi shu protokol.
 *
 * Xavfsizlik:
 *  - faqat `127.0.0.1` ga bog'lanadi (tarmoqdan ko'rinmaydi);
 *  - URL: `/<sessionToken>/<handle>.m4a` — token (128 bit, har server ishga tushishida yangi) va handle (128 bit, har trek
 *    ochilishida yangi) doimiy vaqtda solishtiriladi; boshqa ilova portni topsa ham fayl ololmaydi;
 *  - litsenziya muddati serverda ham tekshiriladi (`expiresAtMs`): muddat o'tgach 410 Gone (fonda uzoq ijroda ham);
 *  - faqat GET/HEAD, sarlavhalar 8 KiB gacha, bir vaqtda 8 ta ulanish, `Cache-Control: no-store`.
 */
class LoopbackServer(
  private val clock: () -> Long = System::currentTimeMillis,
  private val maxConnections: Int = 8,
) {
  class Entry(val file: File, val trackId: String, key: ByteArray, val expiresAtMs: Long) {
    val key: ByteArray = key.copyOf()
  }

  private val random = SecureRandom()
  private val entries = ConcurrentHashMap<String, Entry>()
  @Volatile private var socket: ServerSocket? = null
  @Volatile private var token: String = ""
  private var acceptThread: Thread? = null
  private var pool: ExecutorService? = null
  private val active = AtomicInteger(0)

  val port: Int get() = socket?.localPort ?: -1
  val isRunning: Boolean get() = socket?.let { !it.isClosed } ?: false

  @Synchronized
  fun start(): Int {
    if (isRunning) return port
    val ss = ServerSocket()
    ss.reuseAddress = true
    ss.bind(InetSocketAddress(InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1)), 0), 16)
    token = randomHex(16)
    socket = ss
    val p = ThreadPoolExecutor(0, maxConnections, 30, TimeUnit.SECONDS, SynchronousQueue()) { r ->
      Thread(r, "zornavo-offline-conn").apply { isDaemon = true }
    }
    pool = p
    acceptThread = Thread({ acceptLoop(ss, p) }, "zornavo-offline-accept").apply {
      isDaemon = true
      start()
    }
    return ss.localPort
  }

  @Synchronized
  fun stop() {
    try {
      socket?.close()
    } catch (_: Exception) {
    }
    socket = null
    pool?.shutdownNow()
    pool = null
    acceptThread = null
    unregisterAll()
  }

  /** Faylni ijro uchun ochadi. Qaytaradi: pleyer URL'i. */
  fun register(file: File, trackId: String, key: ByteArray, expiresAtMs: Long): String {
    if (key.size != 32) throw ZdlException("ZDL_FORMAT")
    if (!file.isFile) throw ZdlException("ZDL_NOT_FOUND")
    // Faylni darhol tekshiramiz (sarlavha, uzunlik, birinchi chunk teg) — xato JS tomonda ko'rinsin.
    ZdlReader(file, trackId, key).use { r -> if (r.plainLength > 0) r.chunk(0) }
    val p = start()
    val handle = randomHex(16)
    entries[handle] = Entry(file, trackId, key, expiresAtMs)
    // `.m4a` — AVPlayer/ExoPlayer konteyner turini URL'dan ham aniqlay olishi uchun (server uni e'tiborsiz qoldiradi).
    return "http://127.0.0.1:$p/$token/$handle.m4a"
  }

  fun unregister(urlOrHandle: String) {
    entries.remove(handleOf(urlOrHandle))?.key?.fill(0)
  }

  private fun handleOf(s: String) = s.substringAfterLast('/').removeSuffix(".m4a")

  fun unregisterAll() {
    for (k in entries.keys.toList()) entries.remove(k)?.key?.fill(0)
  }

  val registeredCount: Int get() = entries.size

  private fun acceptLoop(ss: ServerSocket, p: ExecutorService) {
    while (!ss.isClosed) {
      val client = try {
        ss.accept()
      } catch (_: SocketException) {
        break
      } catch (_: Exception) {
        continue
      }
      if (active.incrementAndGet() > maxConnections) {
        active.decrementAndGet()
        closeQuietly(client)
        continue
      }
      try {
        p.execute {
          try {
            handle(client)
          } finally {
            active.decrementAndGet()
            closeQuietly(client)
          }
        }
      } catch (_: Exception) {
        active.decrementAndGet()
        closeQuietly(client)
      }
    }
  }

  internal class Request(val method: String, val path: String, val headers: Map<String, String>)

  private fun handle(client: Socket) {
    client.soTimeout = 15_000
    client.tcpNoDelay = true
    val out = BufferedOutputStream(client.getOutputStream(), 64 * 1024)
    val req = try {
      readRequest(client.getInputStream())
    } catch (_: Exception) {
      null
    }
    if (req == null) return respond(out, 400, "Bad Request")
    if (req.method != "GET" && req.method != "HEAD") return respond(out, 405, "Method Not Allowed", extra = "Allow: GET, HEAD\r\n")
    val parts = req.path.substringBefore('?').trim('/').split('/')
    if (parts.size != 2 || !constantTimeEquals(parts[0], token)) return respond(out, 403, "Forbidden")
    val handle = handleOf(parts[1])
    val entry = entries[handle] ?: return respond(out, 404, "Not Found")
    if (clock() >= entry.expiresAtMs) {
      unregister(handle)
      return respond(out, 410, "Gone")
    }
    val reader = try {
      ZdlReader(entry.file, entry.trackId, entry.key)
    } catch (_: Exception) {
      return respond(out, 500, "Internal Server Error")
    }
    reader.use { r ->
      val total = r.plainLength
      val range = HttpRange.parse(req.headers["range"], total)
      val (status, start, end) = when (range) {
        is RangeResult.Full -> Triple(200, 0L, total - 1)
        is RangeResult.Partial -> Triple(206, range.start, range.end)
        is RangeResult.Unsatisfiable ->
          return respond(out, 416, "Range Not Satisfiable", extra = "Content-Range: bytes */$total\r\n")
      }
      val length = if (total == 0L) 0L else end - start + 1
      val sb = StringBuilder()
      sb.append("HTTP/1.1 ").append(status).append(if (status == 206) " Partial Content" else " OK").append("\r\n")
      sb.append("Content-Type: audio/mp4\r\n")
      sb.append("Accept-Ranges: bytes\r\n")
      sb.append("Cache-Control: no-store\r\n")
      sb.append("Content-Length: ").append(length).append("\r\n")
      if (status == 206) sb.append("Content-Range: bytes ").append(start).append('-').append(end).append('/').append(total).append("\r\n")
      sb.append("Connection: close\r\n\r\n")
      out.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
      if (req.method == "GET" && length > 0) {
        try {
          r.readRange(start, end) { b, o, l -> out.write(b, o, l) }
        } catch (_: ZdlException) {
          // Chunk autentifikatsiyadan o'tmadi (fayl buzilgan): ulanish uziladi, pleyer xato beradi.
          return
        } catch (_: Exception) {
          return // Pleyer ulanishni yopdi (seek) — normal holat.
        }
      }
      try {
        out.flush()
      } catch (_: Exception) {
      }
    }
  }

  private fun respond(out: OutputStream, status: Int, text: String, extra: String = "") {
    try {
      out.write("HTTP/1.1 $status $text\r\nContent-Length: 0\r\nCache-Control: no-store\r\n${extra}Connection: close\r\n\r\n".toByteArray(Charsets.ISO_8859_1))
      out.flush()
    } catch (_: Exception) {
    }
  }

  companion object {
    private const val MAX_HEADER = 8 * 1024

    internal fun readRequest(input: InputStream): Request? {
      val buf = ByteArray(MAX_HEADER)
      var n = 0
      while (true) {
        if (n >= MAX_HEADER) return null
        val c = input.read()
        if (c < 0) return null
        buf[n++] = c.toByte()
        if (n >= 4 && buf[n - 4] == '\r'.code.toByte() && buf[n - 3] == '\n'.code.toByte() && buf[n - 2] == '\r'.code.toByte() && buf[n - 1] == '\n'.code.toByte()) break
      }
      val lines = String(buf, 0, n - 4, Charsets.ISO_8859_1).split("\r\n")
      val first = lines.firstOrNull()?.split(' ') ?: return null
      if (first.size != 3 || !first[2].startsWith("HTTP/1.")) return null
      val headers = HashMap<String, String>()
      for (l in lines.drop(1)) {
        val i = l.indexOf(':')
        if (i <= 0) continue
        headers[l.substring(0, i).trim().lowercase()] = l.substring(i + 1).trim()
      }
      return Request(first[0], first[1], headers)
    }

    internal fun constantTimeEquals(a: String, b: String): Boolean =
      b.isNotEmpty() && MessageDigest.isEqual(a.toByteArray(Charsets.UTF_8), b.toByteArray(Charsets.UTF_8))

    private fun closeQuietly(s: Socket) {
      try {
        s.close()
      } catch (_: Exception) {
      }
    }
  }

  private fun randomHex(bytes: Int): String {
    val b = ByteArray(bytes)
    random.nextBytes(b)
    return b.joinToString("") { "%02x".format(it) }
  }
}
