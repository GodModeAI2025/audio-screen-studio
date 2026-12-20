import AVFoundation
import AppKit
import FileProvider
import Foundation
import Observation
import ScreenCaptureKit
import SwiftUI

enum Area: String, CaseIterable, Identifiable {
    case stage = "Studio"
    case library = "Aufnahmen"
    case planner = "Ablauf"
    case settings = "Einstellungen"
    var id: String { rawValue }
    var icon: String {
        switch self {
        case .stage: "waveform"
        case .library: "rectangle.stack"
        case .planner: "text.bubble"
        case .settings: "gearshape"
        }
    }
}
enum Mode: String, CaseIterable, Identifiable {
    case solo = "Allein"
    case host = "Mit Gästen"
    case join = "Einladung"
    var id: String { rawValue }
}
struct StudioSummary: Sendable {
    let rooms: [Studio], takes: [Take], bytes: Int64
}
@MainActor @Observable final class Monitor {
    var level: Float = 0
    var selfImage: NSImage?
    var displayImage: NSImage?
}
struct Prompt: Codable, Equatable {
    var script = "", title = "", questions = "", ideas = ""
    var speed = 32.0
}
@MainActor @Observable final class StudioModel {
    static weak var current: StudioModel?
    let journal: Journal
    @ObservationIgnored let transfer: Transfer
    @ObservationIgnored let signIn = SignIn()
    @ObservationIgnored var engine: StudioEngine!
    @ObservationIgnored var tasks = [Task<Void, Never>]()
    @ObservationIgnored var tokens = [String: String]()
    @ObservationIgnored var observers = [NSObjectProtocol]()
    @ObservationIgnored var hasStarted = false
    @ObservationIgnored var lastMeter: Int64 = 0
    @ObservationIgnored var lastSelf: Int64 = 0
    @ObservationIgnored var savedState: String = ""
    @ObservationIgnored var captureLock = false
    @ObservationIgnored var credential = ""
    @ObservationIgnored private var accountRevision = 0
    @ObservationIgnored var testMode = false
    @ObservationIgnored var lease: NSObjectProtocol?
    @ObservationIgnored var rendering = Set<String>()
    #if DEBUG
    @ObservationIgnored var controlBounds = CGRect.zero
    @ObservationIgnored var mixerFrames = [String: CGRect]()
    @ObservationIgnored var mixerVolumes = [String: Double]()
    #endif
    var currentStudio: Studio?
    var rooms = [Studio]()
    var takes = [Take]()
    var albums = [String: Album]()
    var completed = Set<String>()
    var verifiedPartial = Set<String>()
    var area: Area? = .stage
    var mode: Mode = .solo { didSet { if mode != oldValue && !sessionOpen { accepted = false } } }
    var projectTitle = "Meine erste Folge"
    var displayName = ""
    var episodeTitle = ""
    var preset = Preset()
    var presets = [String: Preset]()
    var brand: String { online ? liveState?.branding ?? "" : preset.branding }
    var canBrand: Bool { host || participant?.role == "producer" }
    var connectionLabel: String {
        if !preview { return "Privat" }
        if !online { return "Lokal" }
        if liveState?.waiting == true { return "Warteraum" }
        return ready ? "Live" : "Verbindet …"
    }
    var microphones = [DeviceChoice]()
    var cameras = [DeviceChoice]()
    var chosenMicrophone = ""
    var latencyNote: String?
    var monitor = Monitor()
    var remote: CallBridge?
    var invitation = ""
    var invitationText = "" { didSet { if invitationText != oldValue && !sessionOpen { accepted = false } } }
    var origin = "http://127.0.0.1:8787" {
        didSet { if origin != oldValue && !sessionOpen && mode == .host { accepted = false } }
    }
    var accessInput = ""
    var plan: Plan?
    var liveState: StudioState?
    static let offlineTools = Set(["screen", "planner", "assistant", "editor"])
    var flags = StudioModel.offlineTools
    private var studioTools = [String: Set<String>]()
    func rememberTools(_ list: [String], studioID: String) {
        let fresh = Set(list).intersection(Self.offlineTools)
        flags = fresh
        guard studioTools[studioID] != fresh else { return }
        studioTools[studioID] = fresh
        do { try journal.save("studioTools", studioTools) } catch { present(error) }
    }
    func mayEdit(_ room: Studio?) -> Bool {
        guard let room else { return false }
        return !room.isRemote || studioTools[room.id]?.contains("editor") == true
    }
    var connectivity = ""
    var status = "Bereit für die Vorschau"
    var ready = false
    var recordID: String?
    var startMS: Int64 = 0
    var currentTake: Take?
    var busy = false
    var finishing = false
    var preview = false
    var showingShare = false
    var recordingScreen = false
    var muted = false
    var accepted = false
    var allowControl = false
    var storageBytes: Int64 = 0
    var lastFailure = ""
    var transportMessage = ""
    var prompt = Prompt()
    var promptActive = false
    var scrolling = false
    var promptRevision = 0
    var screenList = [SCDisplay]()
    var lastImport = ""
    var knownUpdate: UpdateFeed.Description?
    var scriptKey = "planner.draft"
    var selectedStudio: String?
    var introComplete = false
    var hasGroup = false
    var isRecording: Bool { recordID != nil }
    var sessionOpen: Bool { currentStudio != nil }
    var online: Bool { currentStudio?.isRemote == true }
    var participant: Person? { liveState?.people?.first { $0.id == liveState?.me } }
    var host: Bool { currentStudio?.role == "host" }
    var canStart: Bool {
        if !sessionOpen || !host || isRecording || !accepted || !preview || busy || finishing { return false }
        if online {
            return ready && liveState?.active == nil
                && liveState?.people?.filter({ $0.admitted == 1 }).allSatisfy({
                    $0.consent == 1 && $0.online == true && $0.mediaReady == true
                }) == true
        }
        return true
    }
    var shortState: String {
        "\(isRecording ? "recording":"idle") \(muted ? "muted":"audible") \(sessionOpen ? "open":"closed")"
    }
    var accountID: String { "account." + Data(origin.utf8).sha256 }
    var incoming: Invite? { URL(string: invitationText).flatMap { try? Invite($0) } }
    var invitedStudio: Studio? {
        guard mode == .join, let incoming else { return nil }
        return rooms.first { $0.id == incoming.room }
    }
    var invitationProblem: String? {
        guard let studio = invitedStudio else { return nil }
        if studio.origin != incoming?.origin {
            return "Diese Einladung verweist auf einen anderen Dienst als das gespeicherte Studio."
        }
        if studio.role == "host" {
            return "Du leitest dieses Studio auf diesem Mac. Wähle „Mit Gästen“ und „Vorhandenes Studio öffnen“."
        }
        return nil
    }
    var newStudioValid: Bool {
        if invitedStudio != nil { return invitationProblem == nil }
        guard !displayName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, displayName.count <= 48 else {
            return false
        }
        if mode == .join { return incoming != nil }
        return !projectTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && projectTitle.count <= 80
            && (mode == .solo || plan?.host == true)
    }
    var stepHint: String {
        if isRecording { return "Die Spuren werden auf diesem Mac gesichert." }
        if !preview { return "Die Vorschau startet erst mit deiner Freigabe." }
        if !sessionOpen {
            if let invitationProblem { return invitationProblem }
            if invitedStudio == nil && displayName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                return "Gib vor dem Öffnen deinen Namen ein."
            }
            if mode == .host && plan?.host != true { return "Verbinde unter Einstellungen deinen Studiodienst." }
            if mode == .join && incoming == nil { return "Füge deinen vollständigen Einladungslink ein." }
            if !accepted { return "Bestätige die Aufnahme, um fortzufahren." }
            return "Bereit zum Öffnen."
        }
        if online && !ready { return connectivity }
        if !accepted { return "Stimme vor der nächsten Aufnahme erneut zu." }
        if !host { return "Die Leitung startet die Aufnahme." }
        if !canStart { return "Warte, bis alle Gäste verbunden und einverstanden sind." }
        return "Du kannst die Aufnahme starten."
    }
    init(journal: Journal) throws {
        self.journal = journal
        transfer = Transfer(journal)
        #if DEBUG
        testMode =
            ProcessInfo.processInfo.arguments.contains("--studio-test")
            && ProcessInfo.processInfo.environment["STUDIO_TEST_ROOT"] != nil
        #endif
        try journal.repair()
        studioTools = try journal.read("studioTools", as: [String: Set<String>].self) ?? [:]
        preset = try journal.read("preset", as: Preset.self) ?? Preset()
        presets = try journal.read("presets", as: [String: Preset].self) ?? [:]
        preset.monitor = false
        origin = try journal.read("service", as: String.self) ?? origin
        displayName = try journal.read("name", as: String.self) ?? ""
        prompt = try journal.read(scriptKey, as: Prompt.self) ?? Prompt()
        hasGroup = StudioPaths.usingGroup != nil
        Self.current = self
        engine = StudioEngine(
            store: journal,
            output: .init(
                audio: { [weak self] pcm, rate, level in
                    Task { @MainActor [weak self] in
                        guard let self, preview else { return }
                        if ticksUs() - lastMeter > 75_000 {
                            monitor.level = level
                            lastMeter = ticksUs()
                        }
                        if online { remote?.sound(pcm, rate: rate) }
                    }
                },
                image: { [weak self] lane, bytes in
                    Task { @MainActor [weak self] in
                        guard let self, preview else { return }
                        if lane == .screen && !recordingScreen { return }
                        if lane == .video {
                            monitor.selfImage = NSImage(data: bytes)
                        } else {
                            monitor.displayImage = NSImage(data: bytes)
                        }
                        remote?.picture(lane, jpeg: bytes)
                    }
                },
                error: { [weak self] note in
                    Task { @MainActor [weak self] in await self?.deviceLost(note) }
                },
                shareEnded: { [weak self] note in
                    Task { @MainActor [weak self] in
                        guard let self, recordingScreen else { return }
                        await stopSharing()
                        lastFailure = "Die Bildschirmfreigabe wurde beendet. \(note)"
                    }
                }))
        refreshDevices()
        try refreshFiles()
    }
    func begin() {
        guard !hasStarted else { return }
        hasStarted = true
        #if DEBUG
        if testMode {
            Task { await StudioHarness(self).run() }
        }
        #endif
        for event in [
            AVCaptureDevice.wasConnectedNotification, AVCaptureDevice.wasDisconnectedNotification,
            .AVAudioEngineConfigurationChange,
        ] {
            observers.append(
                NotificationCenter.default.addObserver(forName: event, object: nil, queue: .main) {
                    [weak self] note in
                    let removed = (note.object as? AVCaptureDevice)?.uniqueID
                    let disconnected = note.name == AVCaptureDevice.wasDisconnectedNotification
                    Task { @MainActor [weak self] in
                        guard let self else { return }
                        refreshDevices()
                        guard preview && !testMode else { return }
                        latencyNote = engine.latencyNote()
                        let active = engine.selectedDevices()
                        let unplugged =
                            disconnected && removed != nil && (active.mic == removed || active.camera == removed)
                        if unplugged
                            || (!active.mic.isEmpty && !microphones.contains(where: { $0.id == active.mic }))
                        {
                            await deviceLost(
                                "Ein ausgewähltes Aufnahmegerät wurde getrennt. Wähle eine verfügbare Quelle für die nächste Aufnahme."
                            )
                        }
                    }
                })
        }
        tasks.append(
            Task { [weak self] in
                while !Task.isCancelled {
                    guard let self else { return }
                    await syncAll()
                    try? await Task.sleep(for: .milliseconds(isRecording ? 820 : 1750))
                }
            })
        if !testMode {
            tasks.append(
                Task { [weak self] in
                    guard let self, let saved = try? Vault.get(accountID) else { return }
                    try? await verifyAccount(token: saved)
                })
        }
    }
    func cleanup() {
        tasks.forEach { $0.cancel() }
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        remote?.destroy()
        try? journal.save(scriptKey, prompt)
        if let lease { ProcessInfo.processInfo.endActivity(lease) }
    }
    func refreshDevices() {
        if testMode { return }
        microphones = Devices.microphones()
        cameras = Devices.cameras()
    }
    func refreshFiles() throws {
        let r = try journal.rooms()
        let t = try journal.takes()
        if rooms != r { rooms = r }
        let fingerprint = t.map { "\($0.id).\($0.state).\($0.pending).\($0.sent).\($0.exported).\($0.note)" }
            .joined()
        let root = journal.root
        storageBytes =
            (try? root.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
                .volumeAvailableCapacityForImportantUsage) ?? 0
        if fingerprint != savedState || !t.isEmpty && takes.isEmpty {
            takes = t
            savedState = fingerprint
            var received = Set<String>()
            var partial = Set<String>()
            for item in t where item.closed {
                if let album = try journal.read("album." + item.id, as: Album.self) { albums[item.id] = album }
                if let m = try journal.read("manifest." + item.id, as: Manifest.self), m.finalized,
                    m.chunks?.count == item.total
                {
                    if m.complete { received.insert(item.id) } else { partial.insert(item.id) }
                }
            }
            completed = received
            verifiedPartial = partial
        }
    }
    func present(_ error: Error) { if !(error is CancellationError) { lastFailure = error.localizedDescription } }
    func job(_ action: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }
        busy = true
        lastFailure = ""
        Task { @MainActor in
            defer { busy = false }
            do { try await action() } catch { present(error) }
        }
    }
    func changeOrigin() {
        accountRevision += 1
        credential = ""
        plan = nil
        accessInput = ""
    }
    func verifyAccount(token: String) async throws {
        accountRevision += 1
        let revision = accountRevision
        let service = try Service(origin, token: token)
        let profile: Plan = try await service.get("account")
        guard revision == accountRevision else { throw CancellationError() }
        let canonical = service.origin.absoluteString
        try checkStudio(
            canonical == (try Service.validate(origin)).absoluteString, "Die Adresse hat sich geändert.")
        origin = canonical
        if !testMode { try Vault.set(accountID, token) }
        credential = token
        plan = profile
        try journal.save("service", canonical)
        accessInput = ""
    }
    func connectLocal() async throws {
        origin = "http://127.0.0.1:8787"
        changeOrigin()
        let key = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(
            ".aufnahmestudio/service/host.key")
        guard let value = try? String(contentsOf: key, encoding: .utf8) else {
            throw StudioError("Lokalen Dienst zuerst mit „Studio-Dienst starten“ öffnen.")
        }
        try await verifyAccount(token: value.trimmingCharacters(in: .whitespacesAndNewlines))
    }
    func logout() async throws {
        let service = try Service(origin, token: credential)
        if !testMode { try Vault.set(accountID, nil) }
        changeOrigin()
        do { let _: [String: Bool] = try await service.post("logout", [:]) } catch {
            throw StudioError(
                "Auf dem Mac abgemeldet. Der Dienst war nicht erreichbar. Eine SSO-Sitzung kann bis zu ihrem Ablauf noch gültig sein."
            )
        }
    }
    func receiveInvite(_ url: URL) {
        do {
            _ = try Invite(url)
            try checkStudio(
                !sessionOpen && !isRecording, "Schließe zuerst das aktuelle Studio. Die Aufnahme läuft weiter.")
            area = .stage
            mode = .join
            invitationText = url.absoluteString
            accepted = false
        } catch { present(error) }
    }
    func previewNow() async throws {
        if preview {
            try checkStudio(!sessionOpen, "Beende zuerst das Studio.")
            preview = false
            monitor = Monitor()
            latencyNote = nil
            await engine.close()
            status = "Bereit für die Vorschau"
            return
        }
        try StudioPaths.writable(journal.root)
        try journal.save("preset", preset)
        #if DEBUG
        if testMode { engine.testInput(preset: preset) } else { try await engine.prepare(preset) }
        #else
        try await engine.prepare(preset)
        #endif
        latencyNote = engine.latencyNote()
        chosenMicrophone = preset.mic
        preview = true
        muted = false
        status = "Vorschau · nur bei dir"
    }
    func changeMic(_ id: String) async throws {
        guard preview else { return }
        var next = preset
        next.mic = id
        try await engine.switchTo(next)
        latencyNote = engine.latencyNote()
        preset = next
        chosenMicrophone = id
        try journal.save("preset", next)
    }
}
