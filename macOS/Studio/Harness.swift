#if DEBUG
import AppIntents
import AppKit
import AVFoundation
import Foundation
import WebKit

/// Runs in the built app, with its own journal and a synthetic microphone/camera.
/// Access through the two explicit Debug-only switches in Tests/desktop.mjs.
@MainActor final class StudioHarness {
    let model: StudioModel
    let root: URL
    init(_ model: StudioModel) {
        self.model = model
        root = model.journal.root
    }
    func write(_ name: String, _ text: String = "ok") throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(name), options: .atomic)
    }
    func wait(_ what: String, _ condition: () -> Bool) async throws {
        for _ in 0..<650 {
            if condition() { return }
            try await Task.sleep(for: .milliseconds(25))
        }
        throw StudioError(
            what + " · " + model.status + " · " + model.lastFailure
                + " · ready \(model.ready) approved \(model.accepted) consent \(model.participant?.consent ?? -1) host \(model.host) invite \(!model.invitation.isEmpty)"
        )
    }
    func flag(_ file: String) async throws {
        try await wait(file) { FileManager.default.fileExists(atPath: self.root.appendingPathComponent(file).path) }
    }
    func screenshot(_ name: String, sheet: Bool = false) async throws {
        try await Task.sleep(for: .milliseconds(380))
        guard
            let window = NSApp.windows.first(where: { $0.isVisible && $0.canBecomeMain && $0.contentView != nil }),
            let view = (sheet ? window.attachedSheet : window)?.contentView
        else { throw StudioError("Fenster fehlt · " + name) }
        view.layoutSubtreeIfNeeded()
        let frame = view.bounds
        if model.area == .stage && !sheet {
            try checkStudio(frame.contains(model.controlBounds), "Bedienung abgeschnitten · " + name)
        }
        guard let rep = view.bitmapImageRepForCachingDisplay(in: frame) else { throw StudioError("Bild fehlt.") }
        view.cacheDisplay(in: frame, to: rep)
        let surface = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: rep.pixelsWide, pixelsHigh: rep.pixelsHigh, bitsPerSample: 8,
            samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0,
            bitsPerPixel: 0)!
        let canvas = NSGraphicsContext(bitmapImageRep: surface)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = canvas
        let box = CGRect(x: 0, y: 0, width: rep.pixelsWide, height: rep.pixelsHigh)
        view.effectiveAppearance.performAsCurrentDrawingAppearance {
            NSColor.windowBackgroundColor.setFill()
            box.fill()
        }
        if let cg = rep.cgImage { canvas.cgContext.draw(cg, in: box) }
        NSGraphicsContext.restoreGraphicsState()
        guard let data = surface.representation(using: .png, properties: [:]) else {
            throw StudioError("PNG fehlt.")
        }
        try data.write(to: root.appendingPathComponent(name + ".png"))
    }
    func editor(_ t: Take, mixing: Bool = false) async throws {
        let dir = try model.journal.directory(t)
        model.currentTake = t
        func find(_ v: NSView) -> WKWebView? {
            if let web = v as? WKWebView, web.url?.lastPathComponent == "index.html", !web.isLoading { return web }
            for child in v.subviews { if let w = find(child) { return w } }
            return nil
        }
        var editor: WKWebView?
        try await wait("Editor") {
            for w in NSApp.windows {
                if let v = w.contentView, let web = find(v) {
                    editor = web
                    return true
                }
            }
            return false
        }
        guard let editor else { throw StudioError("Keine Verbindung zum Schnittfenster.") }
        try await screenshot(mixing ? "mischung" : "schnitt", sheet: true)
        if CommandLine.arguments.contains("--studio-voices-test") {
            let value = try await editor.evaluateJavaScript("document.querySelector('#end').valueAsNumber")
            try checkStudio(value as? Double == 8.06, "Ende um eine Millisekunde verschoben.")
            try await mixerActions()
        }
        func cuts() -> [URL] {
            ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []).filter
            { $0.lastPathComponent.hasPrefix(mixing ? "Mischung · " : "Schnitt · ") }
        }
        _ = try await editor.evaluateJavaScript(
            "window.webkit.messageHandlers.edit.postMessage({session:'falsch',action:'export',start:0,end:0.2}); true"
        )
        try await Task.sleep(for: .milliseconds(100))
        try checkStudio(cuts().isEmpty, "Unbekannter Auftrag wurde akzeptiert.")
        let accepted = try await editor.evaluateJavaScript(
            """
            (()=>{const a=document.querySelector('#start'), b=document.querySelector('#end');
            a.value='0.1';b.value='0.4';a.dispatchEvent(new Event('input'));
            const cut=document.querySelector('#cut');if(cut.disabled)return false;cut.click();return true})()
            """)
        try checkStudio(accepted as? Bool == true, "Export deaktiviert.")
        try await wait("Schnittdatei") { cuts().count == 1 }
        let pcm = try AVAudioFile(forReading: cuts()[0])
        try checkStudio(pcm.length == 14_400, "Schnitt hat nicht genau 14.400 Samples.")
        model.currentTake = nil
    }
    func script(_ op: String) async throws -> String {
        // Never address another application or request Automation privileges.
        try await Task.detached {
            let command = NSAppleEventDescriptor(
                eventClass: 0x4175_5374, eventID: 0x446F_4974,
                targetDescriptor: NSAppleEventDescriptor(processIdentifier: getpid()),
                returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
            command.setParam(NSAppleEventDescriptor(string: op), forKeyword: keyDirectObject)
            let reply = try command.sendEvent(options: [.waitForReply, .neverInteract], timeout: 4)
            guard let text = reply.paramDescriptor(forKeyword: keyDirectObject)?.stringValue else {
                throw StudioError(
                    reply.paramDescriptor(forKeyword: keyErrorString)?.stringValue ?? "Keine AppleScript-Antwort.")
            }
            return text
        }.value
    }
    func run() async {
        do {
            try await wait("Start") { NSApp.windows.contains(where: { $0.isVisible && $0.canBecomeMain }) }
            if CommandLine.arguments.contains("--studio-call-test")
                || CommandLine.arguments.contains("--studio-pair-test")
                || CommandLine.arguments.contains("--studio-voices-test")
            {
                if CommandLine.arguments.contains("--studio-voices-test") {
                    try await fourVoices()
                } else if CommandLine.arguments.contains("--studio-pair-test") {
                    try await pairedStudios()
                } else {
                    try await conference()
                }
                try write("success")
                // Deliver Quit like an AppKit menu event, outside this Swift
                // task, so terminateLater can wait for an outstanding export.
                NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0)
                return
            }
            try await Task.sleep(for: .milliseconds(720))
            try await screenshot("start")
            let withEditor = Studio(
                id: UUID().uuidString, title: "A", member: UUID().uuidString, name: "Test", role: "host",
                origin: "https://studio.invalid")
            let withoutEditor = Studio(
                id: UUID().uuidString, title: "B", member: UUID().uuidString, name: "Test", role: "host",
                origin: "https://studio.invalid")
            model.rememberTools(["editor", "unbekannt"], studioID: withEditor.id)
            try checkStudio(
                model.flags == ["editor"] && !model.mayEdit(withoutEditor),
                "Unbekannte oder fremde Freigabe wurde übernommen.")
            model.rememberTools([], studioID: withoutEditor.id)
            try checkStudio(
                model.mayEdit(withEditor) && !model.mayEdit(withoutEditor),
                "Freigaben verschiedener Studios vermischt.")
            let flags = try Journal(root).read("studioTools", as: [String: Set<String>].self)
            try checkStudio(
                flags?[withEditor.id] == ["editor"] && flags?[withoutEditor.id] == [],
                "Freigaben nicht wiederhergestellt.")
            model.flags = StudioModel.offlineTools
            guard let win = NSApp.windows.first(where: { $0.isVisible && $0.canBecomeMain }) else {
                throw StudioError("Fenster fehlt.")
            }
            let original = win.frame
            win.appearance = NSAppearance(named: .aqua)
            win.setContentSize(NSSize(width: 1030, height: 706))
            try await screenshot("klein")
            win.setFrame(original, display: true)
            win.appearance = NSAppearance(named: .darkAqua)
            let link = URL(
                string: "aufnahmestudio://studio/join?origin=http%3A%2F%2F127.0.0.1%3A8787#invite="
                    + UUID().uuidString.lowercased() + "." + String(repeating: "z", count: 43))!
            model.receiveInvite(link)
            try checkStudio(
                !model.preview && !model.accepted && model.incoming != nil && model.mode == .join,
                "Einladung darf nur vorausfüllen.")
            model.mode = .solo
            model.invitationText = ""
            model.displayName = "Studio Mainz"
            model.projectTitle = "Stadtgespräche"
            model.episodeTitle = "Wege ins Grüne"
            model.preset.branding = "PERSPEKTIVE"
            model.preset.monitor = true
            model.preset.layout = "Fokus"
            try model.savePreset("Gespräch")
            let restored = try Journal(root).read("presets", as: [String: Preset].self)
            try checkStudio(
                restored?["Gespräch"]?.monitor == false && restored?["Gespräch"]?.layout == "Fokus"
                    && restored?["Gespräch"]?.branding == "PERSPEKTIVE", "Gespeicherte Vorlage fehlerhaft.")
            try model.removePreset("Gespräch")
            try checkStudio(
                try Journal(root).read("presets", as: [String: Preset].self)?.isEmpty == true,
                "Vorlage wurde nicht entfernt.")
            model.preset.monitor = false
            model.preset.resolution = "720p"
            model.prompt.script =
                "Willkommen bei Stadtgespräche.\n\nHeute geht es um die Frage, wie grün eine Stadt sein kann.\n\nWas verändert sich, wenn aus Asphalt ein Garten wird?"
            model.prompt.title = model.episodeTitle
            try await model.previewNow()
            model.accepted = true
            try await model.open()
            try checkStudio(try await script("status") == "idle audible open", "AppleScript-Status stimmt nicht.")
            try write("locked")
            try await flag("release")
            model.allowControl = true
            try checkStudio(try await script("mute") == "idle muted open", "AppleScript-Mikrofon stimmt nicht.")
            try checkStudio(try await script("unmute") == "idle audible open", "AppleScript-Mikrofon bleibt stumm.")
            print("AppleEvent AuStDoIt · Status, Mikrofon aus und Mikrofon an bestätigt")
            try write("ready")
            try await wait("CLI-Start") { model.isRecording }
            let first = model.recordID!
            model.promptActive = true
            try await screenshot("aufnahme")
            model.recordingScreen = true
            for i in 0..<5 {
                try model.engine.testScreen(i)
                try await Task.sleep(for: .milliseconds(50))
            }
            await model.stopSharing()
            try await Task.sleep(for: .milliseconds(100))
            model.recordingScreen = true
            for i in 10..<15 {
                try model.engine.testScreen(i)
                try await Task.sleep(for: .milliseconds(50))
            }
            await model.stopSharing()
            model.promptActive = false
            try write("shares")
            try await wait("CLI-Stopp") {
                !model.isRecording && !model.finishing && model.albums[first]?.tracks.count == 3
            }
            let parts = try model.journal.parts(first)
            try checkStudio(parts.filter { $0.track == .screen }.count >= 2, "Zweite Bildschirmfreigabe fehlt.")
            try checkStudio(!model.allowControl && !model.accepted, "Freigabe ist noch aktiv.")
            try await flag("intents")
            try await model.agree()
            model.allowControl = true
            let time = ticksUs()
            _ = try await ToggleStudioIntent().perform()
            let a = (ticksUs() - time) / 1000
            try checkStudio(model.isRecording, "Start über AppIntent fehlgeschlagen.")
            try await Task.sleep(for: .milliseconds(300))
            let time2 = ticksUs()
            _ = try await MuteStudioIntent().perform()
            let b = (ticksUs() - time2) / 1000
            try checkStudio(model.muted, "Mikrofon nicht stumm.")
            try await Task.sleep(for: .milliseconds(320))
            let time3 = ticksUs()
            _ = try await StopStudioIntent().perform()
            let c = (ticksUs() - time3) / 1000
            try checkStudio(!model.isRecording, "Stopp über AppIntent fehlgeschlagen.")
            try write("timings.json", "[\(a),\(b),\(c)]")
            model.area = .library
            try await screenshot("bibliothek")
            try await editor(model.journal.take(first))
            model.area = .planner
            try await screenshot("ablauf")
            model.area = .settings
            try await screenshot("einstellungen")
            try checkStudio(model.lastFailure.isEmpty, model.lastFailure)
            await model.leave()
            try write("success")
            NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0)
        } catch {
            try? write("failure", error.localizedDescription)
            FileHandle.standardError.write(Data("Harness · \(error.localizedDescription)\n".utf8))
            exit(1)
        }
    }
}
#endif

#if DEBUG
extension StudioHarness {
    func pairedStudios() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let origin = env["TEST_SERVICE"], origin.hasPrefix("http://127.0.0.1:"), let role = env["TEST_PAIR"],
            root.lastPathComponent == role
        else { throw StudioError("Lokaler Vergleich fehlt.") }
        let other = root.deletingLastPathComponent().appendingPathComponent(role == "host" ? "guest" : "host")
        func peer(_ file: String) async throws {
            try await wait(file) { FileManager.default.fileExists(atPath: other.appendingPathComponent(file).path) }
        }
        let host = role == "host"
        model.origin = origin
        model.preset.resolution = "720p"
        model.preset.rate = host ? 48000 : 44100
        model.displayName = host ? "Sina" : "Jo"
        model.projectTitle = "Fernstudio"
        if host {
            model.mode = .host
            try await model.verifyAccount(token: env["TEST_KEY"]!)
            try await model.previewNow()
            model.accepted = true
            try await model.open()
            try await wait("Studio bereit") { model.canStart && !model.invitation.isEmpty }
            try write("invite.url", model.invitation)
            try await wait("Gast im Warteraum") { model.liveState?.people?.first { $0.admitted == 0 } != nil }
            guard let guest = model.liveState?.people?.first(where: { $0.admitted == 0 }), let bridge = model.remote
            else { throw StudioError("Gast fehlt.") }
            try await bridge.action("admit", ["id": guest.id, "role": "producer"])
        } else {
            try await peer("invite.url")
        }
        var guestID = ""
        for index in 1...2 {
            if host {
                model.episodeTitle = "Folge \(index)"
                if index == 2 {
                    try await peer("zurück")
                    try checkStudio(!model.canStart && !model.accepted, "Zustimmung wurde wiederverwendet.")
                    try await model.agree()
                }
                try await wait("Alle Stimmen bereit") { model.canStart && model.liveState?.people?.count == 2 }
                let people = model.liveState?.people ?? []
                guard let producing = people.first(where: { $0.role == "producer" }) else {
                    throw StudioError("Produktionsrolle fehlt.")
                }
                if index == 1 { guestID = producing.id }
                try checkStudio(guestID == producing.id, "Neuer Sitz beim Wiederbeitritt.")
                try await wait("Rückmeldung") { model.liveState?.chat?.last?.text == "Bereit \(index)" }
                try await model.execute("start")
            } else {
                let link = try String(contentsOf: other.appendingPathComponent("invite.url"), encoding: .utf8)
                guard let url = URL(string: link), url.absoluteString.hasPrefix(origin + "/#invite=") else {
                    throw StudioError("Unpassende Adresse.")
                }
                var deep = URLComponents()
                deep.scheme = index == 1 ? "aufnahmestudio" : "riversidefm"
                deep.host = "studio"
                deep.path = "/join"
                deep.queryItems = [URLQueryItem(name: "origin", value: origin)]
                deep.fragment = url.fragment
                if index == 2 {
                    deep.queryItems = [URLQueryItem(name: "origin", value: "https://anders.invalid")]
                    model.receiveInvite(deep.url!)
                    try checkStudio(
                        !model.newStudioValid && model.invitationProblem != nil,
                        "Ein anderer Dienst erhielt den gespeicherten Sitz.")
                    deep.queryItems = [URLQueryItem(name: "origin", value: origin)]
                }
                model.receiveInvite(deep.url!)
                try checkStudio(!model.preview && !model.accepted && model.mode == .join, "Ungefragte Aufnahme.")
                try await model.previewNow()
                model.accepted = true
                try await model.open()
                try await wait("Als Produktion zugelassen") {
                    model.ready && model.participant?.role == "producer" && model.participant?.consent == 1
                }
                if index == 2 { try write("zurück") }
                try await model.changeBrand("Staffel \(index)")
                try await model.send("Bereit \(index)")
            }
            try await wait("Aufnahmestart") { model.isRecording }
            try checkStudio(
                model.brand == "Staffel \(index)" && model.liveState?.active?.title == "Folge \(index)",
                "Marke oder Folgentitel falsch.")
            let id = model.recordID!
            if !host {
                try await Task.sleep(for: .milliseconds(2200))
                try await model.execute("stop")
            }
            try await wait("Abschluss beider Stimmen") {
                !model.isRecording && !model.finishing && model.albums[id]?.tracks.count == (host ? 4 : 2)
                    && (host
                        ? model.completed.contains(id) : model.takes.first(where: { $0.id == id })?.acked == true)
            }
            try checkStudio(
                !model.accepted && model.rooms.count == 1 && model.takes.count == index,
                "Projekt oder Zustimmung falsch.")
            if !host { await model.leave() }
            print(role, "Folge", index, "abgeschlossen.")
        }
        if host {
            try await peer("left")
            guard let connection = model.remote else { throw StudioError("Anruf beendet.") }
            try await connection.action("remove", ["id": guestID])
            try await model.regenerate()
            try await wait("Gast entfernt") { model.liveState?.people?.count == 1 }
            try write("renewed.url", model.invitation)
            try await wait("Neuer Gast ohne alte Rechte") {
                model.liveState?.people?.contains { $0.admitted == 0 && $0.online == true } == true
            }
            guard let waiting = model.liveState?.people?.first(where: { $0.admitted == 0 }) else {
                throw StudioError("Kein Warteraum.")
            }
            try checkStudio(
                waiting.id != guestID && waiting.role == "guest" && waiting.consent == 0,
                "Alte Berechtigung blieb bestehen.")
            try await peer("waiting")
            try await connection.action("admit", ["id": waiting.id, "role": "guest"])
            try await peer("admitted")
            let original = URL(string: model.invitation)!
            await model.leave()
            model.receiveInvite(original)
            try checkStudio(
                !model.newStudioValid && model.invitationProblem != nil && !model.preview,
                "Eigene Einladung ließ einen zweiten Platz zu.")
        } else {
            try write("left")
            try await peer("renewed.url")
            let prior = model.rooms[0]
            func again(_ file: String) async throws {
                let link = try String(contentsOf: other.appendingPathComponent(file), encoding: .utf8)
                model.receiveInvite(URL(string: link)!)
                if !model.preview { try await model.previewNow() }
                model.accepted = true
                try await model.open()
            }
            do {
                try await again("invite.url")
                throw StudioError("Die alte Einladung hat einen entzogenen Zugang wieder geöffnet.")
            } catch let e as HTTPFailure where e.code == 403 {}
            try checkStudio(
                !model.sessionOpen && model.rooms == [prior], "Alte Einladung hat das lokale Projekt verändert.")
            try await again("renewed.url")
            try await wait("Erneut im Warteraum") { model.liveState?.waiting == true }
            try checkStudio(
                !model.ready && model.liveState?.chat == nil && model.participant == nil, "Zu früh im Gespräch.")
            try write("waiting")
            try await wait("Neue Zulassung als Gast") {
                model.ready && model.participant?.role == "guest" && model.participant?.consent == 1
            }
            try checkStudio(
                model.rooms.count == 1 && model.rooms[0].member != prior.member
                    && model.rooms[0].directory == prior.directory && model.takes.count == 2 && !model.canBrand,
                "Gastzugang oder lokale Aufnahmen nach der Neueinladung falsch.")
            try write("admitted")
            await model.leave()
        }
    }
    func conference() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let origin = env["TEST_SERVICE"], origin.hasPrefix("http://127.0.0.1:"), let key = env["TEST_KEY"]
        else { throw StudioError("Lokaler Testdienst fehlt.") }
        if let prior = env["TEST_RESTORE_KEY"] {
            // In Debug the integration runner supplies the synthetic room key
            // over an ephemeral pipe instead of touching the user's keychain.
            guard let room = try model.journal.rooms().first, room.origin == origin,
                let t = try model.journal.takes().first
            else { throw StudioError("Kein Testprojekt zum Wiederherstellen.") }
            try checkStudio(
                t.interrupted && !model.preview && !model.isRecording, "Keine sichere Wiederherstellung.")
            model.tokens[room.id] = prior
            try await wait("Teilaufnahme empfangen") {
                model.verifiedPartial.contains(t.id)
                    && model.albums[t.id]?.tracks.count
                        == (CommandLine.arguments.contains("--studio-early-test") ? 2 : 5)
            }
            let settled = try model.journal.take(t.id)
            try checkStudio(
                settled.acked && settled.pending == 0 && !model.completed.contains(settled.id),
                "Teilaufnahme als vollständig gemeldet.")
            try checkStudio(
                !model.preview && !model.isRecording && !model.sessionOpen, "Mikrofon nach Neustart aktiv.")
            return
        }
        model.origin = origin
        try await model.verifyAccount(token: key)
        model.mode = .host
        model.displayName = "Studio"
        model.projectTitle = "Gespräch"
        model.episodeTitle = "Zwei Perspektiven"
        model.preset.resolution = "720p"
        model.prompt.script = "Nur beim Host sichtbares Manuskript."
        try await model.previewNow()
        model.accepted = true
        try await model.open()
        try await wait("Am Dienst anmelden") { model.canStart && !model.invitation.isEmpty }
        if CommandLine.arguments.contains("--studio-crash-test"), let studio = model.currentStudio {
            let pipe = FileHandle(fileDescriptor: 3, closeOnDealloc: false)
            try pipe.write(contentsOf: Data(model.roomKey(studio).utf8))
        }
        try write("invite.url", model.invitation)
        try await wait("Warteraum") { model.liveState?.people?.first(where: { $0.admitted == 0 }) != nil }
        guard let guest = model.liveState?.people?.first(where: { $0.admitted == 0 }), let bridge = model.remote
        else { throw StudioError("Gast fehlt.") }
        try await bridge.action("admit", ["id": guest.id, "role": "guest"])
        try await wait("Zustimmung") { model.canStart && model.liveState?.people?.count == 2 }
        func verifyMedia(_ tracks: [String]) async throws {
            for pass in 0..<120 {
                if pass % 25 == 15 {
                    let result = try await bridge.web.evaluateJavaScript(
                        "(()=>{const b=document.getElementById('listen'); if(b.hidden)return false;b.click();return true})()"
                    )
                    print("Wiedergabe mit Bedienelement angefordert", result as? Bool ?? false)
                }
                let times =
                    try await bridge.web.evaluateJavaScript(
                        "Object.fromEntries([...document.querySelectorAll('#grid audio,#grid video')].filter(el=>el.readyState>1&&(el.tagName==='AUDIO'||el.videoWidth>0)).map(e=>[e.dataset.track,e.currentTime]))"
                    ) as? [String: Double] ?? [:]
                if tracks.allSatisfy({ (times[$0] ?? 0) > 0.1 }) { return }
                try await Task.sleep(for: .milliseconds(100))
            }
            let media =
                try await bridge.web.evaluateJavaScript(
                    "JSON.stringify([document.visibilityState,document.getElementById('listen').hidden,...[...document.querySelectorAll('#grid audio,#grid video')].map(e=>[e.dataset.track,e.readyState,e.currentTime,e.paused,e.srcObject?.getTracks()[0]?.muted])])"
                ) as? String ?? "?"
            throw StudioError(
                "Kein Empfang im Mac-Fenster · " + tracks.joined(separator: ", ") + " · " + model.status + " · "
                    + model.lastFailure + " · " + media + " · " + String(describing: bridge.web.frame))
        }
        try await verifyMedia(["audio", "video"])
        try await model.execute("start")
        guard let id = model.recordID else { throw StudioError("Keine laufende Aufnahme.") }
        if CommandLine.arguments.contains("--studio-early-test") {
            try write("early")
            try await flag("finish")
            throw StudioError("Die sehr frühe Unterbrechung wurde nicht ausgeführt.")
        }
        try await model.changeBrand("Klangbild")
        try checkStudio(model.brand == "Klangbild", "Aktuelle Marke fehlt.")
        try await model.send("Start aus dem Mac-Studio")
        try await wait("Chat") {
            model.liveState?.chat?.contains(where: { $0.text == "Hallo aus dem Browser" }) == true
        }
        model.preset.layout = "Fokus"
        model.promptActive = true
        try await verifyMedia(["audio", "video", "screen"])
        // A ready media clock can precede the first decoded pixel or the
        // new grid layout. Require three advancing samples of BOTH video
        // elements, with the expected content, within a bounded interval.
        var previousVideo = -1.0
        var previousScreen = -1.0
        var validFrames = 0
        for pass in 0..<32 {
            let pixels =
                try await bridge.web.evaluateJavaScript(
                    """
                    (()=>{
                      const frame=document.createElement('canvas'),ctx=frame.getContext('2d',{willReadFrequently:true});
                      frame.width=32;frame.height=18;
                      const values=[];
                      for(const kind of ['video','screen']){
                        const el=document.querySelector('video[data-track="'+kind+'"]')
                        if(!el||el.readyState<2||!el.videoWidth)return [];
                        const rect=el.getBoundingClientRect()
                        ctx.clearRect(0,0,32,18);
                        ctx.drawImage(el,0,0,32,18)
                        const p=ctx.getImageData(3,1,1,1).data
                        values.push(el.currentTime,rect.width,rect.height,p[0],p[1],p[2])
                      }
                      return values;
                    })()
                    """) as? [Double] ?? []
            func correct(_ n: Int, _ r: Double, _ g: Double, _ b: Double) -> Bool {
                pixels.count == 12 && pixels[n + 1] >= 80 && pixels[n + 2] >= 60
                    && abs(pixels[n + 3] - r) < 18 && abs(pixels[n + 4] - g) < 18 && abs(pixels[n + 5] - b) < 18
            }
            if correct(0, 22, 129, 68) && correct(6, 48, 85, 124) {
                if pixels[0] > previousVideo && pixels[6] > previousScreen {
                    previousVideo = pixels[0]
                    previousScreen = pixels[6]
                    validFrames += 1
                    if validFrames == 3 {
                        print("PASS Drei laufende Bildpaare mit geprüften Farben und Flächen", pixels)
                        break
                    }
                }
            } else {
                print("Bildwechsel", pass, pixels)
                validFrames = 0
            }
            try await Task.sleep(for: .milliseconds(100))
        }
        try checkStudio(
            validFrames == 3, "Kamera oder Bildschirm fehlt, ist unbewegt, zu klein oder hat die falsche Testfarbe."
        )
        try checkStudio(model.lastFailure.isEmpty, model.lastFailure)
        let focus = try await bridge.web.evaluateJavaScript(
            "document.getElementById('grid').classList.contains('spotlight')")
        try checkStudio(focus as? Bool == true, "Fokusansicht nicht aktiv.")
        model.promptActive = false
        model.preset.layout = "Raster"
        try await screenshot("gespraech")
        let grid = try await bridge.web.evaluateJavaScript(
            "!document.getElementById('grid').classList.contains('spotlight')")
        try checkStudio(grid as? Bool == true, "Raster nicht aktiv.")
        try write("broadcast")
        for _ in 0..<1300 {
            if FileManager.default.fileExists(atPath: root.appendingPathComponent("finish").path) { break }
            try checkStudio(
                model.recordID == id, "Die Aufnahme wurde unerwartet unterbrochen. " + model.lastFailure)
            try await Task.sleep(for: .milliseconds(100))
        }
        try await flag("finish")
        try await wait("Wiederverbinden") { model.ready && model.recordID == id }
        try await verifyMedia(["audio", "video"])
        try await model.execute("stop")
        for _ in 0..<600 {
            if model.completed.contains(id), model.albums[id]?.tracks.count == 5 { break }
            try await Task.sleep(for: .milliseconds(100))
        }
        guard let album = model.albums[id], album.tracks.count == 5, model.completed.contains(id) else {
            throw StudioError(
                "Unvollständige Übertragung. " + model.transportMessage + " · " + model.status + " · "
                    + model.lastFailure)
        }
        let take = try model.journal.take(id)
        try checkStudio(
            take.acked && take.pending == 0 && !take.interrupted && album.note.isEmpty, "Quittung fehlt.")
        let dir = try model.journal.directory(take)
        var info = [[String: String]]()
        for track in album.tracks {
            let path = dir.appendingPathComponent(track.file)
            let asset = AVURLAsset(url: path)
            let duration = try await asset.load(.duration).seconds
            let playable = try await asset.load(.isPlayable)
            let type: AVMediaType = track.lane == .audio ? .audio : .video
            let actual = try await asset.loadTracks(withMediaType: type)
            info.append([
                "lane": track.lane.rawValue, "source": track.member == guest.id ? "browser" : "mac",
                "ext": path.pathExtension, "duration": String(duration),
                "playable": String(playable && !actual.isEmpty),
            ])
        }
        try JSONEncoder().encode(info).write(to: root.appendingPathComponent("times.json"), options: .atomic)
        try checkStudio(
            info.allSatisfy { $0["playable"] == "true" }, "Eine Spur lässt sich nicht im Mac-Editor öffnen.")
        await model.leave()
        model.area = .library
        try await editor(take, mixing: true)
        let voices = album.tracks.filter { $0.lane == .audio }
        let mix = try await PodcastMix.prepare(voices, folder: dir)
        try await mix.export(from: 0, until: mix.duration, volumes: [:], to: root.appendingPathComponent("Mix.wav"))
        for picture in album.tracks.filter({ $0.lane == .screen || $0.lane == .video }) {
            let video = try await PodcastMix.prepare(voices, picture: picture, folder: dir)
            let label = picture.lane == .screen ? "Bildschirm" : picture.member == guest.id ? "Gast" : "Leitung"
            try await video.export(
                from: 0.65, until: 3.85, volumes: [:], to: root.appendingPathComponent(label + ".mov"))
        }
        let reopened = try Journal(root)
        try checkStudio(
            try reopened.read("album." + id, as: Album.self)?.tracks.count == 5,
            "Das Projekt ließ sich nicht wieder öffnen.")
    }
}
#endif

#if DEBUG
extension StudioHarness {
    // A compact four-person conversation. The first 400 ms carry four known
    // frequencies for checking the audio effects of the actual mixer buttons.
    func fourVoices() async throws {
        let journal = model.journal
        let people = ["Marie", "Alex", "Jun", "Alex"]
        let room = Studio.local(title: "Bauhaus am Fluss", name: people[0])
        try journal.register(room)
        let id = UUID().uuidString.lowercased()
        try journal.start(room, id: id, title: "Stadtgespräche · Wem gehört der Park?", start: clockMS())
        let take = try journal.take(id)
        let folder = try journal.directory(take)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var album = Album(id: id, title: take.title, start: take.start, tracks: [], note: "")
        let delays = [0, 20, 40, 60]
        let frequencies = [310, 460, 690, 880]
        for (i, person) in people.enumerated() {
            let member = i == 0 ? room.member : UUID().uuidString.lowercased()
            let audio = "Stimme-\(i).wav"
            let rate = [48000, 44100, 48000, 44100][i]
            var values = Signal.pcm(0, length: rate * 8, hz: Double(frequencies[i]), rate: Double(rate))
            for n in values.indices {
                let t = Double(n) / Double(rate)
                if t < 0.45 { continue }
                let x = t * 1.55 + Double(i) * 2.3
                let envelope = pow(max(0, sin(x)), 0.4) * (0.25 + 2.6 * abs(sin(x * 12) * cos(x * 4.7)))
                values[n] *= Float(envelope)
            }
            let bytes = PCMConverter.encode(values)
            let data = try Wave.header(bytes: bytes.count, rate: rate) + bytes
            try data.write(to: folder.appendingPathComponent(audio))
            album.tracks.append(
                TrackFile(
                    member: member, name: person, lane: .audio, file: audio, atUs: Int64(delays[i] * 1000),
                    durationUs: 8_000_000))
        }
        let guest = album.tracks[3]
        let video = TrackFile(
            member: guest.member, name: guest.name, lane: .video, file: "Kamera.mov", atUs: 0, durationUs: 8_000_000
        )
        var withCamera = album
        withCamera.tracks.append(video)
        try checkStudio(
            withCamera.displayName(video) == "Alex · 2" && withCamera.displayName(album.tracks[1]) == "Alex · 1",
            "Kamera hat eine andere Bezeichnung als der Ton.")
        try journal.close(id)
        try journal.save("album." + id, album)
        try model.refreshFiles()
        model.area = .library
        try await Task.sleep(for: .milliseconds(500))
        try await editor(journal.take(id), mixing: true)
        try await wait("Schließen des Schnittfensters") {
            NSApp.windows.first(where: { $0.canBecomeMain && $0.isVisible })?.attachedSheet == nil
        }
        try await Task.sleep(for: .milliseconds(450))
    }
    func mixerActions() async throws {
        guard
            let view = NSApp.windows.first(where: { $0.canBecomeMain && $0.isVisible })?.attachedSheet?.contentView
        else { throw StudioError("Editor fehlt.") }
        guard let window = view.window else { throw StudioError("Kein Fenster.") }
        func click(_ key: String) async throws {
            guard let box = model.mixerFrames[key], box.width > 8, box.height > 8,
                view.bounds.contains(box)
            else { throw StudioError("Fehlendes oder verdecktes Ziel " + key) }
            let point = NSPoint(x: box.midX, y: view.bounds.height - box.midY)
            for t in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                guard
                    let m = NSEvent.mouseEvent(
                        with: t, location: point, modifierFlags: [],
                        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                        context: nil, eventNumber: 1, clickCount: 1, pressure: t == .leftMouseDown ? 1 : 0)
                else { throw StudioError("Keine Eingabe.") }
                // Only the front sheet of our own isolated debug window.
                NSApp.postEvent(m, atStart: false)
            }
            try await Task.sleep(for: .milliseconds(160))
        }
        let people = ["Marie", "Alex · 1", "Jun", "Alex · 2"]
        for (i, person) in people.enumerated() {
            let mute = "mute-" + person
            let file = "Stimme-\(i).wav"
            try clickGuard(model.mixerVolumes.isEmpty)
            try await click(mute)
            try checkStudio(model.mixerVolumes == [file: 0], "Falsche Stimme stumm bei " + person)
            try await click("gain-" + person)
            try checkStudio(model.mixerVolumes == [file: 0], "Gesperrter Regler hat reagiert.")
            try await click(mute)
            try clickGuard(model.mixerVolumes.isEmpty)
            try await click("gain-" + person)
            try checkStudio(
                model.mixerVolumes.count == 1 && (0.01...0.99).contains(model.mixerVolumes[file] ?? -1),
                "Falscher Regler bei " + person)
            try await click("reset")
            try clickGuard(model.mixerVolumes.isEmpty)
        }
        try await click("mute-Alex · 2")
        try checkStudio(model.mixerVolumes == ["Stimme-3.wav": 0], "Falscher Exportpegel.")
        try await screenshot("pegeldemo", sheet: true)
        func clickGuard(_ ok: Bool) throws { try checkStudio(ok, "Pegel wurden nicht wiederhergestellt.") }
    }
}
#endif
