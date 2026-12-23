import Foundation

/// HTTP `Range` (RFC 9110 §14.1.2) — faqat bitta `bytes=` oraliq. JS etaloni: `parseRange` (src/zdl.ts).
public enum RangeResult: Equatable {
  case full
  case partial(start: UInt64, end: UInt64)
  case unsatisfiable
}

public enum HttpRange {
  private static let maxSafe: UInt64 = 9_007_199_254_740_991
  private static let regex = try! NSRegularExpression(pattern: "^\\s*bytes\\s*=\\s*(\\d*)\\s*-\\s*(\\d*)\\s*$", options: [.caseInsensitive])

  private static func num(_ s: String) -> UInt64? {
    guard s.count <= 16, let v = UInt64(s), v <= maxSafe else { return nil }
    return v
  }

  public static func parse(_ header: String?, total: UInt64) -> RangeResult {
    guard let header = header, !header.isEmpty else { return .full }
    let ns = header as NSString
    guard let m = regex.firstMatch(in: header, range: NSRange(location: 0, length: ns.length)) else { return .full }
    let a = ns.substring(with: m.range(at: 1))
    let b = ns.substring(with: m.range(at: 2))
    if a.isEmpty && b.isEmpty { return .full }
    if a.isEmpty {
      guard let suffix = num(b), suffix > 0, total > 0 else { return .unsatisfiable }
      return .partial(start: total > suffix ? total - suffix : 0, end: total - 1)
    }
    guard let start = num(a), start < total else { return .unsatisfiable }
    let end = b.isEmpty ? total - 1 : (num(b) ?? total - 1)
    if end < start { return .full }
    return .partial(start: start, end: min(end, total - 1))
  }
}
