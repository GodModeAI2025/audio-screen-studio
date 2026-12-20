import Cocoa
import WebKit

@MainActor final class Seat {
    let bridge: CallBridge
    var round: StudioState?
    var ready = false
    var window: NSWindow!
    var audioTime = 0.0
    var audioCount = 0, images = 0
    init(_ url: URL, _ hint: String) {
        bridge = CallBridge(file: url)
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 420, height: 280), styleMask: [.borderless], backing: .buffered,
            defer: false)
        window.contentView = bridge.web
        window.alphaValue = 0.001
        window.orderBack(nil)
        bridge.onStatus = { [weak self] kind, message in
            print(hint, kind, message)
            self?.ready = kind == "ready"
        }
        bridge.onState = { [weak self] state in self?.round = state }
    }
    func wait(_ text: String, for condition: () -> Bool) async throws {
        for _ in 0..<250 {
            if condition() { return }
            try await Task.sleep(for: .milliseconds(50))
        }
        let x =
            try? await bridge.web.evaluateJavaScript(
                "location.protocol+' '+typeof bridge+' '+typeof RTCPeerConnection+' '+typeof navigator.mediaDevices+' '+navigator.userAgent"
            ) as? String
        print("Browserumgebung", x ?? "-")
        throw StudioError("Zeitüberschreitung " + text)
    }
    func media() async throws -> [String: Double] {
        let js = """
            Object.fromEntries([...document.querySelectorAll('#grid audio,#grid video')].map(e=>[e.dataset.track,e.readyState>1 && (e.tagName==='AUDIO'||e.videoWidth>0) ? e.currentTime : -1]))
            """
        return try await bridge.web.evaluateJavaScript(js) as? [String: Double] ?? [:]
    }
    func input(_ i: Int, screen: Bool = false) throws {
        bridge.sound(PCMConverter.encode(Signal.pcm(i * 1920, length: 1920)), rate: 48000)
        if i % 2 == 0 {
            let frame = CIImage(cvPixelBuffer: try Signal.frame(i))
            let jpeg = CIContext().jpegRepresentation(of: frame, colorSpace: CGColorSpaceCreateDeviceRGB())!
            bridge.picture(.video, jpeg: jpeg)
            if screen { bridge.picture(.screen, jpeg: jpeg) }
        }
    }
}

@main struct CallTest {
    @MainActor static func run() async throws {
        let env = ProcessInfo.processInfo.environment
        let base = env["TEST_SERVICE"]!
        let url = URL(fileURLWithPath: CommandLine.arguments[1]).standardizedFileURL.resolvingSymlinksInPath()
        let api = try Service(base, token: env["TEST_KEY"]!)
        let host: AccessKey = try await api.post("rooms", ["name": "Nia", "title": "Moderation"])
        let guest: AccessKey = try await api.post(
            "join", ["room": host.room, "invite": host.invite!, "name": "Jo"])
        let a = Seat(url, "Host")
        let b = Seat(url, "Gast")
        a.bridge.connect(origin: base, token: host.token)
        b.bridge.connect(origin: base, token: guest.token)
        let source = Task { @MainActor in
            var i = 0
            while !Task.isCancelled {
                try a.input(i)
                try b.input(i)
                i += 1
                try await Task.sleep(for: .milliseconds(42))
            }
        }
        defer { source.cancel() }
        try await a.wait("Host") { a.ready }
        try await b.wait("Warteraum") { b.round?.waiting == true }
        try await a.bridge.action("admit", ["id": guest.member])
        try await b.wait("Gast") {
            b.ready && a.ready && a.round?.people?.allSatisfy { $0.mediaReady == true } == true
        }
        source.cancel()
        try await a.bridge.action("consent", ["yes": true])
        try await b.bridge.action("consent", ["yes": true])
        try await a.bridge.action("start")
        try await b.wait("Start") { b.round?.active != nil }
        try await b.bridge.action("chat", ["text": "Tonprobe"])
        try await a.wait("Chat") { a.round?.chat?.first?.text == "Tonprobe" }
        var passed = false
        for i in 0..<300 {
            try a.input(i, screen: true)
            try b.input(i)
            try await Task.sleep(for: .milliseconds(40))
            if i % 25 == 24 {
                let x = try await a.media()
                let y = try await b.media()
                print("Gegenseite", x, y)
                if [x["audio"], x["video"], y["audio"], y["video"], y["screen"]].allSatisfy({ ($0 ?? 0) > 0.3 }) {
                    passed = true
                    break
                }
            }
        }
        try checkStudio(passed, "Keine beidseitige Medienübertragung.")
        try await a.bridge.action("stop", ["take": a.round!.active!.id])
        try await b.wait("Ende") { b.round?.active == nil }
        for seat in [a, b] {
            seat.bridge.destroy()
            seat.window.orderOut(nil)
        }
        print(
            "PASS Zwei native WebKit-Fenster mit getrennten Gegenstellen, Ton, Kamera, Bildschirm, Chat und Aufnahmesteuerung."
        )
    }
    @MainActor static func main() {
        setbuf(stdout, nil)
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        Task { @MainActor in
            do {
                try await run()
                exit(0)
            } catch {
                print(error)
                exit(1)
            }
        }
        app.run()
    }
}
