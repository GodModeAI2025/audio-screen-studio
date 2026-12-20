import AppKit
import FileProvider
import Foundation

extension StudioModel {
    func open(existing: Studio? = nil) async throws {
        try checkStudio(!sessionOpen && accepted && preview, "Vorschau und Zustimmung fehlen.")
        var studio: Studio
        var token: String?
        var invite: String?
        var replaced: Studio?
        let originalInvitation = invitationText
        let originalMode = mode
        let name = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
        let title = projectTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        if let invitationProblem { throw StudioError(invitationProblem) }
        // A second click on an invitation must not create another member
        // before looking up the stored seat. Bind it to this service and room.
        if let existing = existing ?? invitedStudio {
            if mode == .join {
                try checkStudio(
                    existing.id == incoming?.room && existing.origin == incoming?.origin && existing.role != "host",
                    "Die Einladung gehört nicht zu diesem Zugang.")
            }
            studio = existing
            if existing.isRemote {
                let previous = try roomKey(existing)
                token = previous
                if existing.role == "guest", let link = incoming, mode == .join {
                    let api = try Service(existing.origin, token: previous)
                    do {
                        let seat: [String: String] = try await api.get("seat")
                        try checkStudio(
                            seat["room"] == existing.id && seat["member"] == existing.member,
                            "Der gespeicherte Zugang passt nicht zu diesem Studio.")
                    } catch let failure as HTTPFailure where failure.code == 403 {
                        // Only an explicit denial permits a new request to
                        // join. A network timeout must never duplicate a seat.
                        try journal.canReplace(existing)
                        let visitor = try Service(link.origin)
                        let key: AccessKey = try await visitor.post(
                            "join", ["room": link.room, "invite": link.secret, "name": existing.name])
                        try checkStudio(key.room == existing.id && key.role == "guest", "Ungültiger Gastzugang.")
                        studio = Studio(
                            id: existing.id, title: existing.title, member: key.member, name: existing.name,
                            role: "guest", origin: existing.origin)
                        replaced = existing
                        token = key.token
                    }
                } else if !testMode {
                    invite = try Vault.get("invite." + Vault.key(existing))
                }
            }
        } else {
            try checkStudio(newStudioValid, "Name, Titel und Studiozugang prüfen.")
            if mode == .solo {
                studio = Studio.local(title: title, name: name)
            } else {
                let key: AccessKey
                let base: String
                if mode == .host {
                    let s = try Service(origin, token: credential)
                    key = try await s.post(
                        "rooms",
                        ["name": name, "title": title, "preset": preset.resolution, "branding": preset.branding])
                    base = s.origin.absoluteString
                } else {
                    guard let link = incoming else { throw StudioError("Kein gültiger Link.") }
                    let s = try Service(link.origin)
                    key = try await s.post("join", ["room": link.room, "invite": link.secret, "name": name])
                    base = link.origin
                }
                studio = Studio(
                    id: key.room, title: mode == .host ? title : "Einladung " + String(key.room.prefix(8)),
                    member: key.member, name: name, role: key.role, origin: base)
                token = key.token
                invite = key.invite
            }
        }
        try checkStudio(
            mode == originalMode && (originalMode != .join || invitationText == originalInvitation) && accepted
                && preview && !sessionOpen, "Die Angaben haben sich geändert. Prüfe bitte die Teilnahme erneut.")
        if replaced == nil { try journal.register(studio) }
        if studio.isRemote {
            guard let token else { throw StudioError("Studiozugang fehlt.") }
            if !testMode {
                try Vault.set(Vault.key(studio), token)
                if let invite { try Vault.set("invite." + Vault.key(studio), invite) }
            }
            if let replaced {
                try journal.renewGuest(replaced, with: studio)
                if !testMode { try? Vault.set(Vault.key(replaced), nil) }
            }
            tokens[studio.id] = token
        }
        try journal.save("name", studio.name)
        try journal.save("preset", preset)
        try journal.save(scriptKey, prompt)
        if let previous = try journal.read("planner." + studio.id, as: Prompt.self) { prompt = previous }
        scriptKey = "planner." + studio.id
        currentStudio = studio
        flags = studio.isRemote ? [] : Self.offlineTools
        area = .stage
        ready = !studio.isRemote
        status = studio.isRemote ? "Verbinden …" : "Lokales Studio"
        if let token {
            guard let url = Bundle.main.url(forResource: "call", withExtension: "html", subdirectory: "Bridge")
            else {
                currentStudio = nil
                throw StudioError("Das Medienfenster fehlt im App-Paket.")
            }
            if let invite { invitation = Invite.web(studio, invite: invite) }
            let bridge = CallBridge(file: url)
            remote = bridge
            bridge.onStatus = { [weak self, weak bridge] kind, text in
                guard let self, let bridge, remote === bridge else { return }
                if kind == "command" {
                    lastFailure = text
                    return
                }
                connectivity = text
                ready = kind == "ready"
                if ready { try? journal.resumeNow(studio.id) }
                if !isRecording { status = text }
                if kind == "error" { lastFailure = text }
                if kind == "ended" { Task { await self.deviceLost(text) } }
            }
            bridge.onState = { [weak self, weak bridge] state in
                guard let self, let bridge, remote === bridge else { return }
                syncState(state)
            }
            bridge.mute(muted)
            bridge.mode(preset.layout == "Fokus")
            bridge.connect(origin: studio.origin, token: token)
        }
        try refreshFiles()
    }
    func savePreset(_ raw: String) throws {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        try checkStudio(
            !preview && !name.isEmpty && name.count <= 40, "Gib der Vorlage einen Namen mit bis zu 40 Zeichen.")
        try checkStudio(
            !presets.keys.contains(where: { $0.localizedCaseInsensitiveCompare(name) == .orderedSame }),
            "Dieser Name ist bereits vergeben.")
        var next = presets
        var item = preset
        item.monitor = false
        next[name] = item
        try journal.save("presets", next)
        presets = next
    }
    func removePreset(_ name: String) throws {
        var next = presets
        next.removeValue(forKey: name)
        try journal.save("presets", next)
        presets = next
    }
    func changeBrand(_ raw: String) async throws {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        try checkStudio(
            sessionOpen && canBrand && text.utf16.count <= 36, "Die Studiomarke darf höchstens 36 Zeichen umfassen."
        )
        if online {
            guard let remote else { throw StudioError("Keine Verbindung.") }
            try await remote.action("brand", ["label": text])
        } else {
            preset.branding = text
            try journal.save("preset", preset)
        }
    }
    func roomKey(_ room: Studio) throws -> String {
        if let token = tokens[room.id] { return token }
        guard !testMode, let t = try Vault.get(Vault.key(room)) else {
            throw StudioError("Kein gespeicherter Studiozugang.")
        }
        tokens[room.id] = t
        return t
    }
    func syncState(_ s: StudioState) {
        guard let studio = currentStudio, s.me == studio.member else { return }
        let previous = liveState
        liveState = s
        if let effective = s.flags { rememberTools(effective, studioID: studio.id) }
        if s.waiting { return }
        if s.active == nil, previous?.active != nil {
            accepted = false
            if isRecording { Task { await self.finishLocal() } }
        }
        if let a = s.active {
            if recordID == a.id || finishing { return }
            if isRecording { return }
            // A reloaded app can resume transferring media but cannot append a
            // different recording to the same stream or infer fresh consent.
            if (try? journal.take(a.id)) != nil {
                status = "Unterbrochene Aufnahme · Empfang läuft"
                return
            }
            guard accepted, participant?.consent == 1, preview else { return }
            do {
                try beginLocal(id: a.id, title: a.title, start: a.start, lag: max(0, s.serverTime - a.start))
            } catch {
                present(error)
                Task { try? await self.remote?.action("stop", ["take": a.id]) }
            }
        } else if accepted && participant?.consent != 1
            && (previous?.waiting != false || previous?.people?.first(where: { $0.id == s.me })?.consent == 1)
        {
            Task { do { try await remote?.action("consent", ["yes": true]) } catch { present(error) } }
        }
    }
    func agree() async throws {
        if online { try await remote?.action("consent", ["yes": true]) }
        accepted = true
    }
    func beginLocal(id: String, title: String, start: Int64, lag: Int64 = 0) throws {
        guard let studio = currentStudio else { throw StudioError("Kein Studio geöffnet.") }
        try checkStudio(accepted && !isRecording && !finishing, "Aufnahme ist nicht bereit.")
        try engine.start(studio, id: id, title: title, start: start, elapsed: lag)
        lease = ProcessInfo.processInfo.beginActivity(
            options: [.userInitiated, .idleSystemSleepDisabled], reason: "Podcast wird aufgenommen")
        startMS = clockMS() - lag
        recordID = id
        status = "Aufnahme läuft"
    }
    func startRecording() async throws {
        guard let studio = currentStudio else { throw StudioError("Öffne zuerst ein Studio.") }
        try checkStudio(canStart, stepHint)
        try StudioPaths.writable(journal.root)
        let draft = episodeTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        let title = draft.isEmpty ? studio.title : draft
        try checkStudio(title.count <= 80, "Der Titel darf höchstens 80 Zeichen umfassen.")
        if online {
            guard let remote else { throw StudioError("Keine Verbindung.") }
            try await remote.action("start", ["title": title])
            // The state event precedes the acknowledgement on this connection.
            try checkStudio(isRecording, "Die Sitzung wurde noch nicht bestätigt.")
        } else {
            try beginLocal(id: UUID().uuidString.lowercased(), title: title, start: clockMS())
        }
    }
    func stopRecording() async throws {
        if online, let id = recordID ?? liveState?.active?.id {
            do {
                guard let remote else { throw StudioError("Verbindung unterbrochen.") }
                try await remote.action("stop", ["take": id])
            } catch {
                await finishLocal(
                    note: "Die Verbindung war beim Beenden unterbrochen. Der gemeinsame Stopp steht aus.")
                try journal.save("pendingStop." + id, true)
                throw StudioError("Lokal gesichert. Der gemeinsame Stopp wird beim Wiederverbinden nachgeholt.")
            }
        }
        if isRecording { await finishLocal() }
    }
    func finishLocal(note: String = "") async {
        guard let id = recordID, !finishing else { return }
        finishing = true
        recordID = nil
        accepted = false
        allowControl = false
        status = "Spuren abschließen …"
        defer {
            finishing = false
            if let lease {
                ProcessInfo.processInfo.endActivity(lease)
                self.lease = nil
            }
        }
        do {
            let pipeline = engine!
            _ = try await Task.detached(priority: .userInitiated) { try pipeline.stop(note: note) }.value
            let t = try journal.take(id)
            status =
                t.interrupted
                ? "Teilaufnahme gesichert" : (online ? "Lokal gesichert · Empfang prüfen" : "Lokal gesichert")
            if !t.note.isEmpty { lastFailure = t.note }
            try refreshFiles()
            if !online { Task { await self.assemble(id) } }
        } catch { present(error) }
    }
    func deviceLost(_ why: String) async {
        guard sessionOpen || preview else { return }
        let wasRecording = recordID
        lastFailure = why
        if let id = wasRecording {
            if online { try? journal.save("pendingStop." + id, true) }
            await finishLocal(note: why)
        }
        await leave()
        lastFailure = why
    }
    func leave() async {
        guard !isRecording && !finishing else { return }
        try? journal.save(scriptKey, prompt)
        scriptKey = "planner.draft"
        prompt = (try? journal.read(scriptKey, as: Prompt.self)) ?? Prompt()
        if recordingScreen { await stopSharing() }
        remote?.destroy()
        remote = nil
        currentStudio = nil
        liveState = nil
        accepted = false
        flags = Self.offlineTools
        recordingScreen = false
        ready = false
        invitation = ""
        promptActive = false
        scrolling = false
        preview = false
        monitor = Monitor()
        latencyNote = nil
        allowControl = false
        muted = false
        await engine.close()
        status = "Bereit für die Vorschau"
    }
    func mute(_ value: Bool) throws {
        try checkStudio(preview, "Kein aktives Mikrofon.")
        engine.mute(value)
        remote?.mute(value)
        muted = value
    }
    func stopSharing() async {
        recordingScreen = false
        monitor.displayImage = nil
        remote?.picture(.screen, jpeg: nil)
        do { try await engine.unshare() } catch { present(error) }
    }
    func chooseScreen() async throws {
        if recordingScreen {
            await stopSharing()
            return
        }
        try checkStudio(sessionOpen && flags.contains("screen"), "Bildschirmfreigabe ist nicht verfügbar.")
        screenList = try await ScreenInput.screens()
        try checkStudio(!screenList.isEmpty, "Es wurde kein Bildschirm freigegeben.")
        showingShare = true
    }
    func beginShare(_ id: CGDirectDisplayID) async throws {
        try await engine.share(id)
        recordingScreen = true
        showingShare = false
    }
    func send(_ text: String) async throws {
        guard let remote, !text.isEmpty else { throw StudioError("Chat ist nicht verfügbar.") }
        try await remote.action("chat", ["text": text])
    }
    func regenerate() async throws {
        guard let s = currentStudio, host else { return }
        let server = try Service(s.origin, token: roomKey(s))
        let values: [String: String] = try await server.post("act", ["op": "newInvite"])
        guard let invite = values["invite"] else { throw StudioError("Einladung fehlt.") }
        if !testMode { try Vault.set("invite." + Vault.key(s), invite) }
        invitation = Invite.web(s, invite: invite)
    }
}
