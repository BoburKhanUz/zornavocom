Pod::Spec.new do |s|
  s.name           = 'ZornavoOffline'
  s.version        = '0.1.0'
  s.summary        = 'Zornavo offline playback: ZDL2 (chunked AES-256-GCM) decryption via a loopback HTTP server'
  s.description    = s.summary
  s.license        = 'UNLICENSED'
  s.author         = 'Zornavo'
  s.homepage       = 'https://zornavo.com'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  # XCTest: ZDL2 test vektorlari (JS/Kotlin bilan bir xil) — `pod lib lint` yoki Xcode test target.
  s.test_spec 'Tests' do |test_spec|
    test_spec.source_files = 'Tests/*.swift'
  end
end
