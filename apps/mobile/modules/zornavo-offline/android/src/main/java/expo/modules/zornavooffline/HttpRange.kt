package expo.modules.zornavooffline

/**
 * HTTP `Range` (RFC 9110 §14.1.2) — faqat bitta `bytes=` oraliq. JS etaloni: `parseRange` (src/zdl.ts);
 * test vektorlari `rangeParse` bo'limida.
 */
sealed class RangeResult {
  object Full : RangeResult()
  data class Partial(val start: Long, val end: Long) : RangeResult()
  object Unsatisfiable : RangeResult()
}

object HttpRange {
  private val RE = Regex("^\\s*bytes\\s*=\\s*(\\d*)\\s*-\\s*(\\d*)\\s*$", RegexOption.IGNORE_CASE)
  private const val MAX_SAFE = 9007199254740991L

  private fun num(s: String): Long? = if (s.length > 16) null else s.toLongOrNull()?.takeIf { it <= MAX_SAFE }

  fun parse(header: String?, total: Long): RangeResult {
    if (header.isNullOrEmpty()) return RangeResult.Full
    val m = RE.matchEntire(header) ?: return RangeResult.Full
    val a = m.groupValues[1]
    val b = m.groupValues[2]
    if (a.isEmpty() && b.isEmpty()) return RangeResult.Full
    if (a.isEmpty()) {
      val suffix = num(b)
      if (suffix == null || suffix == 0L || total == 0L) return RangeResult.Unsatisfiable
      return RangeResult.Partial(maxOf(0L, total - suffix), total - 1)
    }
    val start = num(a)
    if (start == null || start >= total) return RangeResult.Unsatisfiable
    val end = if (b.isEmpty()) total - 1 else (num(b) ?: (total - 1))
    if (end < start) return RangeResult.Full
    return RangeResult.Partial(start, minOf(end, total - 1))
  }
}
