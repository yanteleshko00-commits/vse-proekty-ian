# NEXALVI iOS — native Liquid Glass prototype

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

## Signed build for TestFlight

The manual **NEXALVI signed iPhone build** workflow exports an App Store Connect IPA. It does not upload to Apple or invite testers. An active Apple Developer Program team and matching App Store Connect app record are required. Configure repository Actions variables IOS_TEAM_ID and IOS_BUNDLE_ID, and Actions secrets IOS_DISTRIBUTION_P12_BASE64, IOS_DISTRIBUTION_P12_PASSWORD and IOS_APPSTORE_PROFILE_BASE64. Use a valid Apple Distribution certificate with private key and matching App Store provisioning profile. Never commit signing material or share it in chat. Start the workflow manually on main; after successful export upload the IPA to App Store Connect using Apple's supported tooling, then enable TestFlight. The App Store IPA is not a direct-install file. The ordinary simulator build is unsigned and needs no credentials.
