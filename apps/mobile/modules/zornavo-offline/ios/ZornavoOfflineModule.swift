import ExpoModulesCore

final class OfflineDecryptException: GenericException<String>, @unchecked Sendable {
  override var code: String { "ERR_\(param)" }
  override var reason: String { "Offline file cannot be opened: \(param)" }
}

/// `ZornavoOffline` Expo moduli (iOS). Mantiq: `ZdlCipher.swift`, `HttpRange.swift`, `LoopbackServer.swift`.
/// JS: `modules/zornavo-offline/index.ts`.
public class ZornavoOfflineModule: Module {
  private let server = LoopbackServer()

  public func definition() -> ModuleDefinition {
    Name("ZornavoOffline")

    Constant("formatVersion") { 2 }

    AsyncFunction("register") { (fileUri: String, trackId: String, keyBase64: String, expiresAtMs: Double) throws -> String in
      let url: URL
      if fileUri.hasPrefix("file:"), let u = URL(string: fileUri) {
        url = u
      } else {
        url = URL(fileURLWithPath: fileUri)
      }
      guard let key = Data(base64Encoded: keyBase64) else { throw OfflineDecryptException("ZDL_FORMAT") }
      do {
        return try self.server.register(fileURL: url, trackId: trackId, key: key, expiresAtMs: expiresAtMs)
      } catch let e as ZdlError {
        throw OfflineDecryptException(e.code)
      }
    }

    Function("unregister") { (urlOrHandle: String) in
      self.server.unregister(urlOrHandle)
    }

    Function("unregisterAll") {
      self.server.unregisterAll()
    }

    Function("stop") {
      self.server.stop()
    }

    Function("isRunning") { () -> Bool in
      self.server.isRunning
    }

    OnDestroy {
      self.server.stop()
    }
  }
}
