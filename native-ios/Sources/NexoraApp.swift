import SwiftUI
import WebKit
import UIKit

@main
struct NexoraApp: App {
    var body: some Scene {
        WindowGroup { NexoraRoot() }
    }
}

enum Studio: String, CaseIterable, Identifiable {
    case image, math, project, lobby, chat, text, game

    var id: String { rawValue }
    var title: String {
        switch self {
        case .image: "Фото"
        case .math: "Матем."
        case .project: "Проекты"
        case .lobby: "Лобби"
        case .chat: "Чат"
        case .text: "Текст"
        case .game: "Игры"
        }
    }

    var symbol: String {
        switch self {
        case .image: "photo"
        case .math: "function"
        case .project: "rectangle.on.rectangle"
        case .lobby: "house"
        case .chat: "bubble.left"
        case .text: "doc.text"
        case .game: "gamecontroller"
        }
    }

    // Existing deployment URLs; change here when the Amvera migration is complete.
    var address: String {
        switch self {
        case .image: "https://nexora-image-studio.onrender.com/"
        case .math: "https://nexora-math-studio.onrender.com/"
        case .project: "https://vse-proekty-ian-1.onrender.com/"
        case .lobby: "https://nexora-lobby.onrender.com/"
        case .chat: "https://nexora-lobby.onrender.com/chat"
        case .text: "https://nexora-text-studio.onrender.com/"
        case .game: "https://nexora-lobby.onrender.com/game"
        }
    }

    var url: URL { URL(string: address)! }
}

struct NexoraRoot: View {
    @State private var selected: Studio = .lobby
    @State private var visited: Set<Studio> = [.lobby]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            // Load each service when first selected; preserve its web view during tab changes.
            ForEach(Studio.allCases.filter { visited.contains($0) }) { studio in
                StudioPage(studio: studio)
                    .opacity(studio == selected ? 1 : 0)
                    .allowsHitTesting(studio == selected)
                    .accessibilityHidden(studio != selected)
                    .zIndex(studio == selected ? 1 : 0)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            NativeGlassDock(selection: selected) { studio in
                guard studio != selected else { return }
                var transaction = Transaction()
                transaction.disablesAnimations = true
                withTransaction(transaction) { visited.insert(studio) }
                withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.24)) { selected = studio }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
        }
    }
}

struct NativeGlassDock: View {
    let selection: Studio
    let choose: (Studio) -> Void
    @Namespace private var glassNamespace
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        // Seven destinations, including the center lobby. Apple renders the actual material.
        GlassEffectContainer(spacing: 4) {
            HStack(spacing: 0) {
                ForEach(Studio.allCases) { studio in
                    Button {
                        if reduceMotion {
                            var transaction = Transaction()
                            transaction.disablesAnimations = true
                            withTransaction(transaction) { choose(studio) }
                        } else {
                            choose(studio)
                        }
                    } label: {
                        if studio == selection {
                            label(studio, selected: true)
                                .glassEffect(.regular.interactive(), in: .capsule)
                                .glassEffectID("selection", in: glassNamespace)
                        } else {
                            label(studio, selected: false)
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(studio.title)
                    .accessibilityAddTraits(studio == selection ? .isSelected : [])
                }
            }
            .padding(4)
        }
        .glassEffect(.regular, in: .capsule)
        .frame(maxWidth: 680)
    }

    private func label(_ studio: Studio, selected: Bool) -> some View {
        VStack(spacing: 4) {
            Image(systemName: studio.symbol)
                .font(.system(size: studio == .lobby ? 23 : 21,
                              weight: selected ? .semibold : .medium))
                .frame(height: 27)
            Text(studio.title)
                .font(.system(size: 9, weight: selected ? .semibold : .medium))
                .lineLimit(1)
                .minimumScaleFactor(0.75)
        }
        .foregroundStyle(selected ? Color.accentColor : Color.primary)
        .frame(maxWidth: .infinity, minHeight: 54)
        .contentShape(Rectangle())
    }
}

struct StudioPage: View {
    let studio: Studio
    @State private var loadError: String?
    @State private var reloadID = UUID()
    @State private var loading = true

    var body: some View {
        ZStack {
            StudioWebView(url: studio.url, loadError: $loadError, loading: $loading)
                .id(reloadID)
            if loading && loadError == nil {
                ProgressView("Загрузка раздела…")
                    .padding(18)
                    .glassEffect(.regular, in: .capsule)
                    .allowsHitTesting(false)
            }
            if let error = loadError {
                VStack(spacing: 12) {
                    Image(systemName: "wifi.exclamationmark")
                        .font(.largeTitle)
                    Text("Сервис временно недоступен").font(.headline)
                    Text(error).font(.footnote).foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    Button("Повторить") {
                        loadError = nil
                        loading = true
                        reloadID = UUID()
                    }
                    .buttonStyle(.glass)
                }
                .padding(24)
                .frame(maxWidth: 320)
                .glassEffect(.regular, in: .rect(cornerRadius: 28))
            }
        }
    }
}

struct StudioWebView: UIViewRepresentable {
    let url: URL
    @Binding var loadError: String?
    @Binding var loading: Bool

    func makeCoordinator() -> Coordinator { Coordinator(error: $loadError, loading: $loading) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        // Explicitly prevent the PWA dock from doubling the real native navigation.
        let script = """
        (function() {
          const style = document.createElement('style');
          style.textContent = '.nx-pwa-dock,.nx-argosha-greeting,.argosha-greeting{display:none!important}';
          (document.head || document.documentElement).appendChild(style);
        })();
        """
        config.userContentController.addUserScript(WKUserScript(
            source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.allowsBackForwardNavigationGestures = true
        view.load(URLRequest(url: url))
        return view
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        private var error: Binding<String?>
        private var loading: Binding<Bool>
        init(error: Binding<String?>, loading: Binding<Bool>) { self.error = error; self.loading = loading }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            loading.wrappedValue = false
            error.wrappedValue = nil
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError failure: Error) {
            report(failure)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError failure: Error) {
            report(failure)
        }

        private func report(_ failure: Error) {
            let code = failure as NSError
            guard code.domain != NSURLErrorDomain || code.code != NSURLErrorCancelled else { return }
            loading.wrappedValue = false
            error.wrappedValue = "Проверьте интернет и повторите попытку."
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            loading.wrappedValue = false
            error.wrappedValue = "Веб-процесс остановлен системой."
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            // Open HTTPS links requested in a new tab in the current web view.
            if navigationAction.targetFrame == nil,
               navigationAction.request.url?.scheme == "https" {
                webView.load(navigationAction.request)
            }
            return nil
        }
    }
}
