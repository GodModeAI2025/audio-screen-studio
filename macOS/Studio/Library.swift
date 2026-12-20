import AppKit
import FileProvider
import Foundation

extension StudioModel {
    func assemble(_ id: String) async {
        guard rendering.insert(id).inserted else { return }
        defer { rendering.remove(id) }
        let store = journal
        do {
            let album = try await MediaExport.render(id, store: store)
            albums[id] = album
            try refreshFiles()
            if let t = takes.first(where: { $0.id == id }), let s = rooms.first(where: { $0.id == t.room }) {
                if s.isRemote && host && completed.contains(id) && !isRecording { status = "Alle Spuren empfangen" }
                pingFinder(t)
            }
        } catch { present(error) }
    }
    func syncAll() async {
        do { try refreshFiles() } catch {
            present(error)
            return
        }
        var warnings = [String]()
        let store = journal
        if !isRecording && takes.contains(where: { $0.kind == "asset" && !$0.closed }) {
            do {
                let imported = try await Task.detached { try MediaImport.recover(store) }.value
                if !imported.isEmpty { try refreshFiles() }
                for t in imported { pingFinder(t) }
            } catch { warnings.append(error.localizedDescription) }
        }
        let liveID = currentStudio?.id
        let selected = rooms.filter { $0.isRemote }.sorted { ($0.id == liveID ? 0 : 1) < ($1.id == liveID ? 0 : 1) }
        for room in selected {
            guard !Task.isCancelled else { return }
            do {
                let key = try roomKey(room)
                try await store.retryStops(room: room, token: key)
                let report = await transfer.cycle(
                    room: room, token: key, receive: !isRecording || room.id != liveID, limit: 32)
                if let e = report.firstError { warnings.append(room.title + " · " + e) }
                if !isRecording, room.role == "host" {
                    for take in try store.takes(room.id) where take.closed && take.total > 0 {
                        if let manifest = try store.read("manifest." + take.id, as: Manifest.self),
                            manifest.finalized && manifest.chunks?.count == take.total
                        {
                            if manifest.complete {
                                completed.insert(take.id)
                            } else {
                                verifiedPartial.insert(take.id)
                            }
                        }
                    }
                }
            } catch { warnings.append(room.title + " · " + error.localizedDescription) }
        }
        let fresh = warnings.first ?? ""
        if fresh != transportMessage { transportMessage = fresh }
        do { try refreshFiles() } catch { present(error) }
        if !isRecording && !finishing {
            for t in takes
            where !(t.kind == "asset" && t.interrupted) && !t.exported && t.closed && t.total > 0
                && !rendering.contains(t.id)
            {
                guard let r = rooms.first(where: { $0.id == t.room }) else { continue }
                if !r.isRemote || r.role != "host" || completed.contains(t.id) || verifiedPartial.contains(t.id)
                    || (t.interrupted && albums[t.id] == nil) || t.kind == "asset"
                {
                    await assemble(t.id)
                }
            }
        }
    }
    func reveal(_ item: Take? = nil) {
        do {
            let folder = try item.map { try journal.directory($0) } ?? journal.projects
            try checkStudio(FileManager.default.fileExists(atPath: folder.path), "Erstelle zuerst die Spurdateien.")
            NSWorkspace.shared.open(folder)
        } catch { present(error) }
    }
    func importFiles(_ input: [URL], studio: Studio) async throws {
        let store = journal
        for url in input {
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            let t = try await Task.detached { try MediaImport.add(url, room: studio, journal: store) }.value
            await assemble(t.id)
            lastImport = "Importiert · " + t.title
        }
        try refreshFiles()
    }
    func selectFiles(_ studio: Studio) {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.audio, .movie, .video]
        panel.allowsMultipleSelection = true
        panel.prompt = "Importieren"
        if panel.runModal() == .OK { job { try await self.importFiles(panel.urls, studio: studio) } }
    }
    func pingFinder(_ take: Take? = nil) {
        if hasGroup, let manager = NSFileProviderManager(for: Self.domain) {
            manager.signalEnumerator(for: .rootContainer) { _ in }
            manager.signalEnumerator(for: .workingSet) { _ in }
            if let take, let room = try? journal.room(take.room) {
                for path in [room.directory, room.directory + "/" + take.fileName] {
                    manager.signalEnumerator(for: NSFileProviderItemIdentifier(Data(path.utf8).sha256)) { _ in }
                }
            }
        }
    }
    static let domain = NSFileProviderDomain(
        identifier: NSFileProviderDomainIdentifier(rawValue: "aufnahmestudio-v1"), displayName: "AufnahmeStudio")
    func enableDrive() async throws {
        try checkStudio(hasGroup, "Für die Finder-Erweiterung wird ein gemeinsam signierter Build benötigt.")
        try await NSFileProviderManager.add(Self.domain)
        pingFinder()
        lastImport = "AufnahmeStudio ist im Finder angemeldet."
    }
}
