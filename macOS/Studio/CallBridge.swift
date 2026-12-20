import SwiftUI
import WebKit

struct StudioState: Decodable {
    let me: String, title: String, waiting: Bool, serverTime: Int64
    let active: Active?
    let people: [Person]?
    let chat: [ChatLine]?
    let flags: [String]?
    let branding: String?
    struct Active: Decodable { let id: String, title: String, start: Int64 }
    struct ChatLine: Decodable, Identifiable { let id: Int, name: String, text: String, sent: Int64 }
}

@MainActor final class CallBridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    private(set) var web: WKWebView!
    var onState: ((StudioState) -> Void)?
    var onStatus: ((String, String) -> Void)?
    private var opened = false
    private var muted = false
    private var spotlight = false
    private var loading: (String, String)?
    private var loaded = false
    private var inFlight = Set<Lane>()
    private let file: URL
    init(file: URL) {
        self.file = file
        super.init()
        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .nonPersistent()
        config.preferences.isElementFullscreenEnabled = true
        #if DEBUG
        if ProcessInfo.processInfo.environment["STUDIO_TEST_ROOT"] != nil
            || ProcessInfo.processInfo.environment["TEST_SERVICE"] != nil
        {
            config.userContentController.addUserScript(
                WKUserScript(
                    source:
                        "new MutationObserver(()=>document.querySelectorAll('audio').forEach(el=>{el.muted=true})).observe(document,{subtree:true,childList:true})",
                    injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        #endif
        config.userContentController.add(self, name: "studio")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.setAccessibilityLabel("Live-Bild und Ton der Gäste")
        web.loadFileURL(file, allowingReadAccessTo: file.deletingLastPathComponent())
    }
    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        decisionHandler(
            action.request.url?.standardizedFileURL == file.standardizedFileURL
                && action.targetFrame?.isMainFrame == true ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        opened = false
        loaded = false
        onStatus?("offline", "Anruf wurde unterbrochen. Der lokale Recorder bleibt unabhängig.")
        webView.loadFileURL(file, allowingReadAccessTo: file.deletingLastPathComponent())
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        onStatus?("error", error.localizedDescription)
    }
    func userContentController(
        _ userContentController: WKUserContentController, didReceive message: WKScriptMessage
    ) {
        guard message.frameInfo.isMainFrame, message.webView === web,
            message.frameInfo.request.url?.standardizedFileURL == file.standardizedFileURL,
            let info = message.body as? [String: Any], let event = info["event"] as? String
        else { return }
        switch event {
        case "loaded":
            loaded = true
            mode(spotlight)
            boot()
        case "status":
            if let v = info["data"] as? [String: String], let kind = v["kind"], let detail = v["message"] {
                onStatus?(kind, detail)
            }
        case "state":
            do {
                guard let object = info["data"] else { return }
                let state = try JSONDecoder().decode(
                    StudioState.self, from: JSONSerialization.data(withJSONObject: object))
                onState?(state)
            } catch { onStatus?("error", "Ungültiger Studiostand. \(error.localizedDescription)") }
        default: break
        }
    }
    func connect(origin: String, token: String) {
        loading = (origin, token)
        boot()
    }
    private func boot() {
        guard loaded, let (origin, token) = loading else { return }
        opened = true
        web.callAsyncJavaScript(
            "await bridge.open({origin,token,muted})",
            arguments: ["origin": origin, "token": token, "muted": muted], in: nil, in: .page
        ) { [weak self] result in
            if case .failure(let e) = result { self?.onStatus?("error", e.localizedDescription) }
        }
    }
    func disconnect() {
        loading = nil
        opened = false
        web.evaluateJavaScript("window.bridge?.stop()")
    }
    func destroy() {
        disconnect()
        web.configuration.userContentController.removeScriptMessageHandler(forName: "studio")
        web.stopLoading()
        web.navigationDelegate = nil
    }
    func action(_ op: String, _ data: [String: Any] = [:]) async throws {
        try checkStudio(opened, "Keine aktive Verbindung.")
        try await withCheckedThrowingContinuation { (reply: CheckedContinuation<Void, Error>) in
            web.callAsyncJavaScript(
                "return await bridge.command(params)",
                arguments: ["params": data.merging(["op": op]) { _, b in b }], in: nil, in: .page
            ) { result in
                reply.resume(with: result.map { _ in () })
            }
        }
    }
    func mode(_ spotlight: Bool) {
        self.spotlight = spotlight
        if loaded { web.evaluateJavaScript(spotlight ? "bridge.layout(true)" : "bridge.layout(false)") }
    }
    func mute(_ silent: Bool) {
        muted = silent
        if opened { web.evaluateJavaScript(silent ? "bridge.mute(true)" : "bridge.mute(false)") }
    }
    func sound(_ pcm: Data, rate: Int) {
        guard opened else { return }
        web.callAsyncJavaScript(
            "bridge.pcm(samples,rate)", arguments: ["samples": pcm.base64EncodedString(), "rate": rate], in: nil,
            in: .page
        ) { _ in }
    }
    func picture(_ lane: Lane, jpeg: Data?) {
        guard opened else { return }
        if jpeg != nil && inFlight.contains(lane) { return }
        inFlight.insert(lane)
        web.callAsyncJavaScript(
            "await bridge.setPicture(name,frame)",
            arguments: ["name": lane.rawValue, "frame": jpeg?.base64EncodedString() ?? ""], in: nil, in: .page
        ) { [weak self] result in
            self?.inFlight.remove(lane)
            if case .failure(let error) = result { self?.onStatus?("error", error.localizedDescription) }
        }
    }
}
struct GuestCanvas: NSViewRepresentable {
    let call: CallBridge
    func makeNSView(context: Context) -> WKWebView { call.web }
    func updateNSView(_ view: WKWebView, context: Context) {}
}
