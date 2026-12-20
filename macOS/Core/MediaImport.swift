import Darwin
import Foundation

// An imported file may be provided by a short-lived Finder or sandbox URL.
// Snapshot the complete source before accepting it. A process killed between
// SQLite commits can continue from this private copy without opening the
// user's original again. No uncommitted import goes to the service.
enum MediaImport {
    static let formats: Set<String> = [
        "wav", "mov", "mp4", "webm", "weba", "m4a", "aac", "flac", "mp3", "aif", "aiff", "caf", "m4v", "ogg",
    ]
    private struct Plan: Codable {
        let bytes: Int
        let destination: String?
    }
    private static let fm = FileManager.default
    private static func staging(_ id: String, _ journal: Journal) -> URL {
        journal.root.appendingPathComponent(".import-" + id)
    }

    static func add(
        _ url: URL, name: String? = nil, room: Studio, journal: Journal, folder: URL? = nil,
        progress: ((Int64, Int64) throws -> Void)? = nil
    ) throws -> Take {
        let fileName = name ?? url.lastPathComponent
        let ext = (fileName as NSString).pathExtension.lowercased()
        try checkStudio(
            formats.contains(ext) && fileName.count <= 128 && fileName.utf16.count <= 180 && !fileName.contains("/")
                && fileName == StudioPaths.safe(fileName, max: 128),
            "Eine unterstützte Audio- oder Videodatei wählen.")
        try checkStudio(room.role == "host", "Nur die Leitung darf Medien importieren.")
        let info = try url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey])
        guard info.isRegularFile == true, info.isSymbolicLink != true, let bytes = info.fileSize, bytes > 0 else {
            throw StudioError("Die Quelldatei ist leer oder kein reguläres Medium.")
        }
        try StudioPaths.writable(journal.root, reserve: 2_000_000_000 + Int64(bytes) * 3)
        var destination: String?
        if let folder {
            let target = folder.appendingPathComponent(fileName)
            let root = journal.projects.resolvingSymlinksInPath().path + "/"
            let path = folder.resolvingSymlinksInPath().appendingPathComponent(fileName).path
            try checkStudio(path.hasPrefix(root), "Das Importziel liegt außerhalb der Projekte.")
            try checkStudio(!fm.fileExists(atPath: target.path), "Eine gleichnamige Datei ist bereits vorhanden.")
            destination = String(path.dropFirst(root.count))
        }
        let id = UUID().uuidString.lowercased()
        let copy = staging(id, journal)
        var registered = false
        defer { if !registered { try? fm.removeItem(at: copy) } }
        try fm.copyItem(at: url, to: copy)
        let file = try openStage(copy)
        defer { try? file.close() }
        try checkStudio(flock(file.fileDescriptor, LOCK_EX | LOCK_NB) == 0, "Die Datei wird gerade verwendet.")
        try checkStudio(try file.seekToEnd() == bytes, "Das Medium wurde während des Imports verändert.")
        try file.synchronize()
        let plan = Plan(bytes: bytes, destination: destination)
        try journal.save("import." + id, plan)
        try journal.start(room, id: id, title: fileName, start: clockMS(), kind: "asset")
        registered = true
        do {
            return try finish(
                try journal.take(id), room: room, plan: plan, journal: journal, file: file, progress: progress)
        } catch is CancellationError {
            // The import is still private. Cancelling must not schedule an
            // automatic upload on the next launch.
            try journal.discardImport(id)
            try? fm.removeItem(at: copy)
            throw CocoaError(.userCancelled)
        }
    }

    private static func openStage(_ url: URL) throws -> FileHandle {
        let fd = Darwin.open(url.path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
        guard fd >= 0 else { throw StudioError("Die lokale Importkopie ist nicht lesbar.") }
        var info = stat()
        guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG else {
            Darwin.close(fd)
            throw StudioError("Ungültige Importkopie.")
        }
        return FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    }

    private static func finish(
        _ take: Take, room: Studio, plan: Plan, journal: Journal, file: FileHandle,
        progress: ((Int64, Int64) throws -> Void)? = nil
    ) throws -> Take {
        let id = take.id
        let copy = staging(take.id, journal)
        let parts = try journal.parts(id)
        let ext = (take.title as NSString).pathExtension.lowercased()
        try checkStudio(try file.seekToEnd() == plan.bytes, "Die Importkopie ist unvollständig.")
        try file.seek(toOffset: 0)
        var offset: Int64 = 0
        for part in parts {
            try checkStudio(
                part.track == .asset && part.member == room.member && part.pos == offset && part.format == ext
                    && (try file.read(upToCount: part.size))?.sha256 == part.sha,
                "Der bereits gesicherte Import passt nicht zur Kopie.")
            offset += Int64(part.size)
        }
        while offset < Int64(plan.bytes) {
            try Task.checkCancellation()
            try StudioPaths.writable(journal.root)
            guard let data = try file.read(upToCount: 2 * 1024 * 1024), !data.isEmpty else {
                throw StudioError("Die Importkopie endet zu früh.")
            }
            try journal.append(id, member: room.member, lane: .asset, at: 0, duration: 0, format: ext, data: data)
            offset += Int64(data.count)
            try progress?(offset, Int64(plan.bytes))
        }
        try checkStudio(offset == plan.bytes, "Das Medium wurde während des Imports verändert.")
        if let path = plan.destination {
            let target = journal.projects.appendingPathComponent(path).standardizedFileURL
            let studio = journal.projects.appendingPathComponent(room.directory)
            let resolved = target.deletingLastPathComponent().resolvingSymlinksInPath().path + "/"
            try checkStudio(
                path.hasPrefix(room.directory + "/")
                    && resolved.hasPrefix(studio.resolvingSymlinksInPath().path + "/")
                    && resolved.hasPrefix(journal.projects.resolvingSymlinksInPath().path + "/")
                    && target.lastPathComponent == take.title, "Ungültiges Importziel.")
            if fm.fileExists(atPath: target.path) {
                // A crash between publishing the visible file and closing the
                // journal must not replace a later edit or create a duplicate.
                let attrs = try target.resourceValues(forKeys: [.isSymbolicLinkKey, .isRegularFileKey])
                try checkStudio(
                    attrs.isSymbolicLink != true && attrs.isRegularFile == true
                        && fm.contentsEqual(atPath: target.path, andPath: copy.path),
                    "Eine andere Datei belegt den Namen im Finder. Verschiebe sie vor dem nächsten Versuch.")
            } else {
                let pending = journal.root.appendingPathComponent(".visible-" + id)
                if fm.fileExists(atPath: pending.path) { try fm.removeItem(at: pending) }
                try fm.copyItem(at: copy, to: pending)
                try fm.moveItem(at: pending, to: target)
            }
        }
        try journal.close(id)
        try? fm.removeItem(at: copy)
        return try journal.take(id)
    }

    @discardableResult
    static func recover(_ journal: Journal) throws -> [Take] {
        let pending = try journal.takes().filter { $0.kind == "asset" && !$0.closed }
        var completed = [Take]()
        var failure: Error?
        for t in pending {
            do {
                guard UUID(uuidString: t.id) != nil, let plan = try journal.read("import." + t.id, as: Plan.self)
                else {
                    try journal.close(
                        t.id, note: "Import unterbrochen. Bitte die ursprüngliche Datei erneut importieren.")
                    continue
                }
                let url = staging(t.id, journal)
                let file = try openStage(url)
                defer { try? file.close() }
                if flock(file.fileDescriptor, LOCK_EX | LOCK_NB) != 0 { continue }
                guard try !journal.take(t.id).closed else { continue }
                completed.append(
                    try finish(t, room: journal.room(t.room), plan: plan, journal: journal, file: file))
            } catch {
                if (try? journal.take(t.id).closed) != true { failure = error }
            }
        }
        if let failure { throw failure }
        return completed
    }
}
