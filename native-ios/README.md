# NEXORA iOS — native Liquid Glass prototype

This is a separate iOS application, not a change to the installed website or the PWA. It uses Apple's public SwiftUI APIs (GlassEffectContainer, glassEffect and glassEffectID) from the iOS 26 SDK. The dock has seven service buttons with the lobby in the middle, using SF Symbols and system light/dark appearance. No private Apple framework, WebGL or CSS is used for the native material.

## Build
Requires a Mac compatible with Xcode 26 or newer, Xcode 26+ and XcodeGen.
```sh
brew install xcodegen
cd native-ios
xcodegen generate
open NEXORA.xcodeproj
```
For a device installation select your signing team and a unique bundle identifier in Xcode. Choose an iOS 26+ device and Run. CI builds for the simulator without code signing.

## Integration and limits
- Service addresses are in Studio.address in Sources/NexoraApp.swift. Initially these are the existing Render addresses from the repository, not a claim that the services are online. Replace them when Amvera migration is ready.
- WKWebView uses the default persistent website data store and retains visited service views while the app remains alive; the PWA dock is suppressed to avoid duplicate controls.
- This is an initial native shell. File exports/downloads, OAuth flows, cross-service links, app icon assets, memory management under real device pressure, and App Store distribution require separate validation or implementation. No credentials or signing certificates are included.
- Safari/PWA cannot call these SwiftUI APIs. The web version stays unchanged.
