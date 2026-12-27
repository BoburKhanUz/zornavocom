import CryptoKit
import Foundation

/// ZDL2 (chunk'li AES-256-GCM) o'quvchisi. Format va test vektorlari: `modules/zornavo-offline/src/zdl.ts`,
/// `test-vectors/zdl2-vectors.json` (JS va Kotlin bilan bir xil). Ochiq matn diskka yozilmaydi: kerakli chunk'lar
/// xotirada ochiladi va darhol javob oqimiga beriladi.
public struct ZdlError: Error, Equatable {
  public let code: String
  public init(_ code: String) { self.code = code }
}

public struct ZdlHeader {
  public static let headerLength = 32
  public static let tagLength = 16
  public static let minChunk = 16
  public static let maxChunk = 4 * 1024 * 1024
  static let magic: [UInt8] = [0x5A, 0x44, 0x4C, 0x32]

  public let chunkSize: Int
  public let plainLength: UInt64
  public let noncePrefix: [UInt8]
  public let raw: [UInt8]

  public var chunkCount: UInt64 { plainLength == 0 ? 0 : (plainLength + UInt64(chunkSize) - 1) / UInt64(chunkSize) }
  public var encryptedLength: UInt64 { UInt64(Self.headerLength) + plainLength + UInt64(Self.tagLength) * chunkCount }

  public static func parse(_ raw: [UInt8]) throws -> ZdlHeader {
    guard raw.count >= headerLength, Array(raw[0..<4]) == magic, raw[4] == 2 else { throw ZdlError("ZDL_FORMAT") }
    for i in [5, 6, 7, 28, 29, 30, 31] where raw[i] != 0 { throw ZdlError("ZDL_FORMAT") }
    let chunk = readU32(raw, 8)
    let plain = (UInt64(readU32(raw, 12)) << 32) | UInt64(readU32(raw, 16))
    guard chunk >= UInt32(minChunk), chunk <= UInt32(maxChunk), plain <= (UInt64(1) << 53) else { throw ZdlError("ZDL_FORMAT") }
    return ZdlHeader(chunkSize: Int(chunk), plainLength: plain, noncePrefix: Array(raw[20..<28]), raw: Array(raw[0..<headerLength]))
  }

  static func readU32(_ b: [UInt8], _ o: Int) -> UInt32 {
    (UInt32(b[o]) << 24) | (UInt32(b[o + 1]) << 16) | (UInt32(b[o + 2]) << 8) | UInt32(b[o + 3])
  }
}

enum ZdlCrypto {
  static func u32(_ v: UInt64) -> [UInt8] {
    [UInt8((v >> 24) & 0xFF), UInt8((v >> 16) & 0xFF), UInt8((v >> 8) & 0xFF), UInt8(v & 0xFF)]
  }

  static func nonce(_ prefix: [UInt8], _ index: UInt64) -> [UInt8] { prefix + u32(index) }

  static func aad(_ trackId: String, _ header: [UInt8], _ index: UInt64) -> [UInt8] {
    Array(trackId.utf8) + [0] + header + u32(index)
  }

  static func openChunk(key: SymmetricKey, header: ZdlHeader, trackId: String, index: UInt64, sealed: Data) throws -> Data {
    guard sealed.count >= ZdlHeader.tagLength else { throw ZdlError("ZDL_FORMAT") }
    do {
      let box = try AES.GCM.SealedBox(
        nonce: AES.GCM.Nonce(data: nonce(header.noncePrefix, index)),
        ciphertext: sealed.prefix(sealed.count - ZdlHeader.tagLength),
        tag: sealed.suffix(ZdlHeader.tagLength)
      )
      return try AES.GCM.open(box, using: key, authenticating: aad(trackId, header.raw, index))
    } catch {
      throw ZdlError("ZDL_AUTH")
    }
  }
}

/// Bitta shifrlangan fayl ustidan tasodifiy kirishli o'quvchi (bitta ulanish uchun; thread-safe emas).
public final class ZdlReader {
  public let header: ZdlHeader
  private let handle: FileHandle
  private let trackId: String
  private let key: SymmetricKey
  private var cachedIndex: UInt64 = .max
  private var cached = Data()

  public init(url: URL, trackId: String, key: Data) throws {
    guard key.count == 32 else { throw ZdlError("ZDL_FORMAT") }
    guard let h = try? FileHandle(forReadingFrom: url) else { throw ZdlError("ZDL_NOT_FOUND") }
    handle = h
    self.trackId = trackId
    self.key = SymmetricKey(data: key)
    do {
      let size = try h.seekToEnd()
      try h.seek(toOffset: 0)
      guard size >= UInt64(ZdlHeader.headerLength), let raw = try h.read(upToCount: ZdlHeader.headerLength), raw.count == ZdlHeader.headerLength else {
        throw ZdlError("ZDL_FORMAT")
      }
      header = try ZdlHeader.parse([UInt8](raw))
      guard size == header.encryptedLength else { throw ZdlError("ZDL_FORMAT") }
    } catch {
      try? h.close()
      throw (error as? ZdlError) ?? ZdlError("ZDL_FORMAT")
    }
  }

  deinit { close() }

  public var plainLength: UInt64 { header.plainLength }

  public func chunk(_ index: UInt64) throws -> Data {
    if index == cachedIndex { return cached }
    guard index < header.chunkCount else { throw ZdlError("ZDL_RANGE") }
    let cs = UInt64(header.chunkSize)
    let plainLen = Int(min(cs, header.plainLength - index * cs))
    try handle.seek(toOffset: UInt64(ZdlHeader.headerLength) + index * (cs + UInt64(ZdlHeader.tagLength)))
    guard let sealed = try handle.read(upToCount: plainLen + ZdlHeader.tagLength), sealed.count == plainLen + ZdlHeader.tagLength else {
      throw ZdlError("ZDL_FORMAT")
    }
    let plain = try ZdlCrypto.openChunk(key: key, header: header, trackId: trackId, index: index, sealed: sealed)
    wipe(&cached)
    cached = plain
    cachedIndex = index
    return plain
  }

  /// [start, endInclusive] oralig'ini `sink` ga beradi. `sink` false qaytarsa — to'xtaydi (ulanish yopilgan).
  public func readRange(_ start: UInt64, _ endInclusive: UInt64, sink: (Data) -> Bool) throws {
    guard endInclusive >= start, endInclusive < header.plainLength else { throw ZdlError("ZDL_RANGE") }
    let cs = UInt64(header.chunkSize)
    var i = start / cs
    while i <= endInclusive / cs {
      let plain = try chunk(i)
      let base = i * cs
      let from = Int(max(start, base) - base)
      let to = Int(min(endInclusive + 1, base + UInt64(plain.count)) - base)
      if !sink(plain.subdata(in: from..<to)) { return }
      i += 1
    }
  }

  public func readRangeData(_ start: UInt64, _ endInclusive: UInt64) throws -> Data {
    var out = Data()
    try readRange(start, endInclusive) { out.append($0); return true }
    return out
  }

  public func close() {
    wipe(&cached)
    cachedIndex = .max
    try? handle.close()
  }

  private func wipe(_ d: inout Data) {
    d.resetBytes(in: 0..<d.count)
    d = Data()
  }
}
