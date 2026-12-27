import Darwin
import Foundation
import Security

/// Offline ijro uchun loopback HTTP server: faqat 127.0.0.1, tasodifiy port, sessiya tokeni (Android
/// `LoopbackServer.kt` bilan bir xil protokol).
///
/// Nega loopback (AVAssetResourceLoaderDelegate emas): react-native-track-player (SwiftAudioEx) `AVURLAsset` ni o'zi
/// yaratadi va resource loader delegate'ini o'rnatishga yo'l bermaydi — kutubxonani fork qilmasdan maxsus sxema
/// ishlamaydi. AVPlayer esa oddiy `http://127.0.0.1:<port>/...` ni Range so'rovlari bilan o'ynaydi; server `.zdl` ning
/// so'ralgan qismini xotirada ochadi. Ochiq matn diskka yozilmaydi.
///
/// BSD soketlar (Network.framework emas): `NWListener` da bog'lanish manzilini aniq 127.0.0.1 bilan cheklash
/// ishonchli emas; `bind(127.0.0.1)` esa tarmoq interfeyslaridan ko'rinmasligini kafolatlaydi.
public final class LoopbackServer {
  public struct Entry {
    let url: URL
    let trackId: String
    let key: Data
    let expiresAtMs: Double
  }

  private let clock: () -> Double
  private let maxConnections: Int
  private let lock = NSLock()
  private var entries: [String: Entry] = [:]
  private var listenFd: Int32 = -1
  private var token = ""
  private(set) public var port: UInt16 = 0
  private var active = 0
  private let connQueue = DispatchQueue(label: "com.zornavo.offline.conn", attributes: .concurrent)

  public init(clock: @escaping () -> Double = { Date().timeIntervalSince1970 * 1000 }, maxConnections: Int = 8) {
    self.clock = clock
    self.maxConnections = maxConnections
  }

  deinit { stop() }

  public var isRunning: Bool {
    lock.lock(); defer { lock.unlock() }
    return listenFd >= 0
  }

  @discardableResult
  public func start() throws -> UInt16 {
    lock.lock(); defer { lock.unlock() }
    if listenFd >= 0 { return port }
    let fd = socket(AF_INET, SOCK_STREAM, 0)
    guard fd >= 0 else { throw ZdlError("ERR_SOCKET") }
    var yes: Int32 = 1
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
    var addr = sockaddr_in()
    addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
    addr.sin_family = sa_family_t(AF_INET)
    addr.sin_port = 0
    addr.sin_addr.s_addr = inet_addr("127.0.0.1")
    let bound = withUnsafePointer(to: &addr) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
    }
    guard bound == 0, listen(fd, 16) == 0 else {
      Darwin.close(fd)
      throw ZdlError("ERR_SOCKET")
    }
    var out = sockaddr_in()
    var len = socklen_t(MemoryLayout<sockaddr_in>.size)
    _ = withUnsafeMutablePointer(to: &out) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(fd, $0, &len) }
    }
    port = UInt16(bigEndian: out.sin_port)
    listenFd = fd
    token = Self.randomHex(16)
    let thread = Thread { [weak self] in self?.acceptLoop(fd) }
    thread.name = "zornavo-offline-accept"
    thread.start()
    return port
  }

  public func stop() {
    lock.lock()
    let fd = listenFd
    listenFd = -1
    port = 0
    entries.removeAll()
    lock.unlock()
    if fd >= 0 {
      shutdown(fd, SHUT_RDWR)
      Darwin.close(fd)
    }
  }

  /// Faylni ijro uchun ochadi va pleyer URL'ini qaytaradi. Kalit va birinchi chunk darhol tekshiriladi.
  public func register(fileURL: URL, trackId: String, key: Data, expiresAtMs: Double) throws -> String {
    guard key.count == 32 else { throw ZdlError("ZDL_FORMAT") }
    let reader = try ZdlReader(url: fileURL, trackId: trackId, key: key)
    if reader.plainLength > 0 { _ = try reader.chunk(0) }
    reader.close()
    let p = try start()
    let handle = Self.randomHex(16)
    lock.lock()
    entries[handle] = Entry(url: fileURL, trackId: trackId, key: key, expiresAtMs: expiresAtMs)
    let t = token
    lock.unlock()
    // `.m4a` — AVPlayer konteyner turini URL'dan ham aniqlay olishi uchun (server uni e'tiborsiz qoldiradi).
    return "http://127.0.0.1:\(p)/\(t)/\(handle).m4a"
  }

  static func handleOf(_ s: String) -> String {
    var h = s.split(separator: "/").last.map(String.init) ?? s
    if h.hasSuffix(".m4a") { h.removeLast(4) }
    return h
  }

  public func unregister(_ urlOrHandle: String) {
    let handle = Self.handleOf(urlOrHandle)
    lock.lock(); entries[handle] = nil; lock.unlock()
  }

  public func unregisterAll() {
    lock.lock(); entries.removeAll(); lock.unlock()
  }

  public var registeredCount: Int {
    lock.lock(); defer { lock.unlock() }
    return entries.count
  }

  // MARK: - Ulanishlar

  private func acceptLoop(_ fd: Int32) {
    while true {
      let client = accept(fd, nil, nil)
      if client < 0 {
        if errno == EINTR { continue }
        // Soket yopildi (stop) yoki tizim uni qaytarib oldi (ilova suspend) — keyingi register qayta ishga tushiradi.
        lock.lock()
        if listenFd == fd { listenFd = -1; Darwin.close(fd) }
        lock.unlock()
        return
      }
      var yes: Int32 = 1
      setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
      var tv = timeval(tv_sec: 15, tv_usec: 0)
      setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
      setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
      lock.lock()
      let allowed = active < maxConnections
      if allowed { active += 1 }
      lock.unlock()
      guard allowed else { Darwin.close(client); continue }
      connQueue.async { [weak self] in
        defer { Darwin.close(client) }
        self?.handle(client)
        self?.lock.lock(); self?.active -= 1; self?.lock.unlock()
      }
    }
  }

  struct Request {
    let method: String
    let path: String
    let headers: [String: String]
  }

  static func parseRequest(_ data: Data) -> Request? {
    guard let text = String(data: data, encoding: .isoLatin1) else { return nil }
    let lines = text.components(separatedBy: "\r\n")
    let first = lines.first?.split(separator: " ", omittingEmptySubsequences: false).map(String.init) ?? []
    guard first.count == 3, first[2].hasPrefix("HTTP/1.") else { return nil }
    var headers: [String: String] = [:]
    for l in lines.dropFirst() {
      guard let i = l.firstIndex(of: ":"), i != l.startIndex else { continue }
      headers[l[..<i].trimmingCharacters(in: .whitespaces).lowercased()] = l[l.index(after: i)...].trimmingCharacters(in: .whitespaces)
    }
    return Request(method: first[0], path: first[1], headers: headers)
  }

  private func readHead(_ fd: Int32) -> Data? {
    var buf = Data()
    var byte: UInt8 = 0
    let end: [UInt8] = [13, 10, 13, 10]
    while buf.count < 8 * 1024 {
      let n = read(fd, &byte, 1)
      if n <= 0 { return nil }
      buf.append(byte)
      if buf.count >= 4 && Array(buf.suffix(4)) == end { return buf.prefix(buf.count - 4) }
    }
    return nil
  }

  @discardableResult
  private func writeAll(_ fd: Int32, _ data: Data) -> Bool {
    data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) -> Bool in
      guard var p = raw.baseAddress else { return true }
      var left = raw.count
      while left > 0 {
        let n = write(fd, p, left)
        if n <= 0 { return false }
        left -= n
        p = p.advanced(by: n)
      }
      return true
    }
  }

  private func respond(_ fd: Int32, _ status: Int, _ text: String, extra: String = "") {
    writeAll(fd, Data("HTTP/1.1 \(status) \(text)\r\nContent-Length: 0\r\nCache-Control: no-store\r\n\(extra)Connection: close\r\n\r\n".utf8))
  }

  private func handle(_ fd: Int32) {
    guard let head = readHead(fd), let req = Self.parseRequest(head) else { return respond(fd, 400, "Bad Request") }
    guard req.method == "GET" || req.method == "HEAD" else { return respond(fd, 405, "Method Not Allowed", extra: "Allow: GET, HEAD\r\n") }
    let parts = (req.path.split(separator: "?").first.map(String.init) ?? "").split(separator: "/").map(String.init)
    lock.lock()
    let tok = token
    let handle = parts.count == 2 ? Self.handleOf(parts[1]) : ""
    let entry = parts.count == 2 ? entries[handle] : nil
    lock.unlock()
    guard parts.count == 2, Self.constantTimeEquals(parts[0], tok) else { return respond(fd, 403, "Forbidden") }
    guard let e = entry else { return respond(fd, 404, "Not Found") }
    if clock() >= e.expiresAtMs {
      unregister(handle)
      return respond(fd, 410, "Gone")
    }
    guard let reader = try? ZdlReader(url: e.url, trackId: e.trackId, key: e.key) else { return respond(fd, 500, "Internal Server Error") }
    defer { reader.close() }
    let total = reader.plainLength
    let status: Int
    let start: UInt64
    let end: UInt64
    switch HttpRange.parse(req.headers["range"], total: total) {
    case .full:
      status = 200; start = 0; end = total == 0 ? 0 : total - 1
    case let .partial(s, en):
      status = 206; start = s; end = en
    case .unsatisfiable:
      return respond(fd, 416, "Range Not Satisfiable", extra: "Content-Range: bytes */\(total)\r\n")
    }
    let length: UInt64 = total == 0 ? 0 : end - start + 1
    var head2 = "HTTP/1.1 \(status) \(status == 206 ? "Partial Content" : "OK")\r\n"
    head2 += "Content-Type: audio/mp4\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\n"
    head2 += "Content-Length: \(length)\r\n"
    if status == 206 { head2 += "Content-Range: bytes \(start)-\(end)/\(total)\r\n" }
    head2 += "Connection: close\r\n\r\n"
    guard writeAll(fd, Data(head2.utf8)) else { return }
    if req.method == "GET" && length > 0 {
      // Autentifikatsiya xatosi (buzilgan chunk) yoki pleyer ulanishni yopgan (seek) — ulanish shunchaki uziladi.
      try? reader.readRange(start, end) { self.writeAll(fd, $0) }
    }
  }

  static func constantTimeEquals(_ a: String, _ b: String) -> Bool {
    let x = Array(a.utf8), y = Array(b.utf8)
    guard !y.isEmpty, x.count == y.count else { return false }
    var diff: UInt8 = 0
    for i in 0..<x.count { diff |= x[i] ^ y[i] }
    return diff == 0
  }

  static func randomHex(_ n: Int) -> String {
    var b = [UInt8](repeating: 0, count: n)
    _ = SecRandomCopyBytes(kSecRandomDefault, n, &b)
    return b.map { String(format: "%02x", $0) }.joined()
  }
}
