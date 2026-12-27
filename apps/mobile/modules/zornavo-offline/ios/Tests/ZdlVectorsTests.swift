import XCTest
@testable import ZornavoOffline

/// JS (`src/zdl.ts`) va Kotlin (`ZdlVectorsTest.kt`) bilan bir xil test vektorlari.
final class ZdlVectorsTests: XCTestCase {
  static func vectorsURL() -> URL {
    URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent() // Tests
      .deletingLastPathComponent() // ios
      .deletingLastPathComponent() // zornavo-offline
      .appendingPathComponent("test-vectors/zdl2-vectors.json")
  }

  static func load() throws -> [String: Any] {
    let data = try Data(contentsOf: vectorsURL())
    return try JSONSerialization.jsonObject(with: data) as! [String: Any]
  }

  static func hex(_ s: String) -> Data {
    var out = Data(capacity: s.count / 2)
    var i = s.startIndex
    while i < s.endIndex {
      let j = s.index(i, offsetBy: 2)
      out.append(UInt8(s[i..<j], radix: 16)!)
      i = j
    }
    return out
  }

  static func tempFile(_ data: Data) throws -> URL {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".zdl")
    try data.write(to: url)
    return url
  }

  func testDecryptsEveryVectorAndRange() throws {
    let v = try Self.load()
    let key = Self.hex(v["keyHex"] as! String)
    for vec in v["vectors"] as! [[String: Any]] {
      let plain = Self.hex(vec["plaintextHex"] as! String)
      let url = try Self.tempFile(Self.hex(vec["fileHex"] as! String))
      defer { try? FileManager.default.removeItem(at: url) }
      let r = try ZdlReader(url: url, trackId: vec["trackId"] as! String, key: key)
      XCTAssertEqual(r.plainLength, UInt64(plain.count))
      if !plain.isEmpty { XCTAssertEqual(try r.readRangeData(0, UInt64(plain.count - 1)), plain) }
      for rr in vec["ranges"] as! [[String: Any]] {
        let header = rr["header"] as? String
        let parsed = HttpRange.parse(header, total: UInt64(plain.count))
        switch rr["status"] as! Int {
        case 416: XCTAssertEqual(parsed, .unsatisfiable)
        case 200: XCTAssertEqual(parsed, .full)
        default:
          let s = UInt64(rr["start"] as! Int), e = UInt64(rr["end"] as! Int)
          XCTAssertEqual(parsed, .partial(start: s, end: e))
          XCTAssertEqual(try r.readRangeData(s, e), Self.hex(rr["bodyHex"] as! String))
        }
      }
      r.close()
    }
  }

  func testRejectsNegativeVectors() throws {
    let v = try Self.load()
    let key = Self.hex(v["keyHex"] as! String)
    let vectors = v["vectors"] as! [[String: Any]]
    for n in v["negative"] as! [[String: Any]] {
      let base = vectors.first { ($0["name"] as! String) == (n["base"] as! String) }!
      var file = [UInt8](Self.hex(base["fileHex"] as! String))
      var trackId = base["trackId"] as! String
      var k = [UInt8](key)
      switch n["mutation"] as! String {
      case "flipByte": file[n["offset"] as! Int] ^= 1
      case "truncate": file = Array(file[0..<(n["offset"] as! Int)])
      case "wrongTrackId": trackId = "a3000000-0000-4000-8000-0000000000ff"
      case "wrongKey": k[0] ^= 0xff
      case "badMagic": file[0] = 1
      default: XCTFail("unknown mutation")
      }
      let plain = Self.hex(base["plaintextHex"] as! String)
      let url = try Self.tempFile(Data(file))
      defer { try? FileManager.default.removeItem(at: url) }
      var code = "OK"
      do {
        let r = try ZdlReader(url: url, trackId: trackId, key: Data(k))
        if let ok = n["okRange"] as? [Int] {
          XCTAssertEqual(try r.readRangeData(UInt64(ok[0]), UInt64(ok[1])), plain.subdata(in: ok[0]..<(ok[1] + 1)))
        }
        let fr = n["failRange"] as! [Int]
        _ = try r.readRangeData(UInt64(fr[0]), UInt64(fr[1]))
      } catch let e as ZdlError {
        code = e.code
      }
      XCTAssertEqual(code, n["error"] as! String, n["name"] as! String)
    }
  }

  func testRangeParsingMatchesJs() throws {
    let v = try Self.load()
    for c in v["rangeParse"] as! [[String: Any]] {
      let header = c["header"] as? String
      let total = UInt64(c["total"] as! Int)
      let e = c["expect"] as! [String: Any]
      let expected: RangeResult
      switch e["kind"] as! String {
      case "full": expected = .full
      case "unsatisfiable": expected = .unsatisfiable
      default: expected = .partial(start: UInt64(e["start"] as! Int), end: UInt64(e["end"] as! Int))
      }
      XCTAssertEqual(HttpRange.parse(header, total: total), expected, "\(String(describing: header)) total=\(total)")
    }
  }
}

final class LoopbackServerTests: XCTestCase {
  func fetch(_ url: String, range: String? = nil, method: String = "GET") -> (Int, [String: String], Data) {
    var req = URLRequest(url: URL(string: url)!)
    req.httpMethod = method
    if let range = range { req.setValue(range, forHTTPHeaderField: "Range") }
    req.cachePolicy = .reloadIgnoringLocalCacheData
    let sem = DispatchSemaphore(value: 0)
    var result: (Int, [String: String], Data) = (0, [:], Data())
    URLSession(configuration: .ephemeral).dataTask(with: req) { data, resp, _ in
      let http = resp as? HTTPURLResponse
      var headers: [String: String] = [:]
      for (k, v) in http?.allHeaderFields ?? [:] { headers[String(describing: k).lowercased()] = String(describing: v) }
      result = (http?.statusCode ?? 0, headers, data ?? Data())
      sem.signal()
    }.resume()
    _ = sem.wait(timeout: .now() + 10)
    return result
  }

  func testServesRangesEnforcesTokenAndExpiry() throws {
    let v = try ZdlVectorsTests.load()
    let key = ZdlVectorsTests.hex(v["keyHex"] as! String)
    let vec = (v["vectors"] as! [[String: Any]]).first { ($0["name"] as! String) == "kb-chunks" }!
    let plain = ZdlVectorsTests.hex(vec["plaintextHex"] as! String)
    let url = try ZdlVectorsTests.tempFile(ZdlVectorsTests.hex(vec["fileHex"] as! String))
    defer { try? FileManager.default.removeItem(at: url) }
    var now = 1000.0
    let server = LoopbackServer(clock: { now })
    defer { server.stop() }
    let u = try server.register(fileURL: url, trackId: vec["trackId"] as! String, key: key, expiresAtMs: 2000)
    XCTAssertTrue(u.hasPrefix("http://127.0.0.1:"))

    let full = fetch(u)
    XCTAssertEqual(full.0, 200)
    XCTAssertEqual(full.2, plain)
    let part = fetch(u, range: "bytes=1000-2100")
    XCTAssertEqual(part.0, 206)
    XCTAssertEqual(part.1["content-range"], "bytes 1000-2100/3000")
    XCTAssertEqual(part.2, plain.subdata(in: 1000..<2101))
    XCTAssertEqual(fetch(u, range: "bytes=5000-").0, 416)

    let parts = u.split(separator: "/").map(String.init)
    XCTAssertEqual(fetch("http://\(parts[1])/\(String(repeating: "0", count: 32))/\(parts[3])").0, 403)
    XCTAssertEqual(fetch("http://\(parts[1])/\(parts[2])/\(String(repeating: "0", count: 32))").0, 404)
    XCTAssertEqual(fetch(u, method: "POST").0, 405)

    now = 2000
    XCTAssertEqual(fetch(u).0, 410)
    XCTAssertEqual(server.registeredCount, 0)
  }

  func testRegisterRejectsWrongKey() throws {
    let v = try ZdlVectorsTests.load()
    var key = [UInt8](ZdlVectorsTests.hex(v["keyHex"] as! String))
    key[0] ^= 1
    let vec = (v["vectors"] as! [[String: Any]]).first { ($0["name"] as! String) == "hello" }!
    let url = try ZdlVectorsTests.tempFile(ZdlVectorsTests.hex(vec["fileHex"] as! String))
    defer { try? FileManager.default.removeItem(at: url) }
    XCTAssertThrowsError(try LoopbackServer().register(fileURL: url, trackId: vec["trackId"] as! String, key: Data(key), expiresAtMs: .infinity))
  }
}
