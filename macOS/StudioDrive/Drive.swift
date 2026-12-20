import FileProvider
import Foundation
import UniformTypeIdentifiers

// Stable, hashed path IDs are resolved exclusively through a fresh listing.
// No path supplied by Finder is appended to the host's data root.
final class StudioItem: NSObject, NSFileProviderItem {
    let itemIdentifier: NSFileProviderItemIdentifier
    let parentItemIdentifier: NSFileProviderItemIdentifier
    let filename: String
    let contentType: UTType
    let documentSize: NSNumber?
    let contentModificationDate: Date?
    let capabilities: NSFileProviderItemCapabilities
    let itemVersion: NSFileProviderItemVersion
    let file: URL
    let fingerprint: String
    let room: Studio?
    init(file: URL, relative: String, parent: NSFileProviderItemIdentifier, room: Studio?) throws {
        let attrs = try file.resourceValues(forKeys: [
            .isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey, .contentModificationDateKey,
        ])
        try checkStudio(
            attrs.isSymbolicLink != true && (attrs.isDirectory == true || attrs.isRegularFile == true),
            "Datei ist kein Projektmedium.")
        let dir = attrs.isDirectory == true
        let root = relative.isEmpty
        self.file = file
        self.room = room
        filename = root ? "AufnahmeStudio" : file.lastPathComponent
        itemIdentifier = root ? .rootContainer : NSFileProviderItemIdentifier(Data(relative.utf8).sha256)
        parentItemIdentifier = parent
        contentType = dir ? .folder : UTType(filenameExtension: file.pathExtension) ?? .data
        documentSize = dir ? nil : NSNumber(value: attrs.fileSize ?? 0)
        contentModificationDate = attrs.contentModificationDate
        var caps: NSFileProviderItemCapabilities =
            dir ? [.allowsContentEnumerating, .allowsReading] : [.allowsReading]
        if dir && !root && room?.role == "host" { caps.insert(.allowsAddingSubItems) }
        capabilities = caps
        fingerprint =
            Data(
                "\(relative)|\(attrs.fileSize ?? 0)|\(attrs.contentModificationDate?.timeIntervalSince1970 ?? 0)"
                    .utf8
            ).sha256
        let version = Data(fingerprint.utf8)
        itemVersion = NSFileProviderItemVersion(contentVersion: version, metadataVersion: version)
    }
}
final class DriveIndex: @unchecked Sendable {
    let store: Journal
    let sender: Transfer
    private let lookup: @Sendable (Studio) throws -> String?
    init(
        _ store: Journal, lookup: @escaping @Sendable (Studio) throws -> String? = { try Vault.get(Vault.key($0)) }
    ) {
        self.store = store
        sender = Transfer(store)
        self.lookup = lookup
    }
    func snapshot() throws -> [StudioItem] {
        let fm = FileManager.default
        let root = store.projects.resolvingSymlinksInPath()
        var list = [try StudioItem(file: root, relative: "", parent: .rootContainer, room: nil)]
        let rooms = try store.rooms()
        func visit(_ parent: URL, _ id: NSFileProviderItemIdentifier, _ room: Studio?, _ depth: Int) throws {
            if depth > 3 { return }
            let files = try fm.contentsOfDirectory(
                at: parent, includingPropertiesForKeys: [.isDirectoryKey, .isSymbolicLinkKey],
                options: [.skipsHiddenFiles])
            for file in files.sorted(by: {
                $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending
            }) {
                guard let studio = room ?? rooms.first(where: { $0.directory == file.lastPathComponent }) else {
                    continue
                }
                let attrs = try file.resourceValues(forKeys: [
                    .isDirectoryKey, .isSymbolicLinkKey, .isRegularFileKey,
                ])
                guard attrs.isSymbolicLink != true, attrs.isDirectory == true || attrs.isRegularFile == true else {
                    continue
                }
                let sub = String(file.path.dropFirst(root.path.count + 1))
                let item = try StudioItem(file: file, relative: sub, parent: id, room: studio)
                list.append(item)
                if attrs.isDirectory == true { try visit(file, item.itemIdentifier, studio, depth + 1) }
            }
        }
        try visit(root, .rootContainer, nil, 1)
        return list
    }
    func item(_ id: NSFileProviderItemIdentifier) throws -> StudioItem {
        guard let item = try snapshot().first(where: { $0.itemIdentifier == id }) else {
            throw NSFileProviderError(.noSuchItem)
        }
        return item
    }
    func children(_ id: NSFileProviderItemIdentifier) throws -> [StudioItem] {
        try snapshot().filter {
            $0.itemIdentifier != .rootContainer && (id == .workingSet || $0.parentItemIdentifier == id)
        }
    }
    func add(
        source: URL, name: String, parent: NSFileProviderItemIdentifier,
        progress: ((Int64, Int64) throws -> Void)? = nil
    ) throws -> StudioItem {
        let folder = try item(parent)
        guard let room = folder.room, folder.capabilities.contains(.allowsAddingSubItems),
            name == StudioPaths.safe(name, max: 128)
        else { throw CocoaError(.fileWriteNoPermission) }
        let target = folder.file.appendingPathComponent(name)
        try checkStudio(
            !FileManager.default.fileExists(atPath: target.path), "Eine gleichnamige Datei ist bereits vorhanden.")
        _ = try MediaImport.add(
            source, name: name, room: room, journal: store, folder: folder.file, progress: progress)
        let relative = String(target.path.dropFirst(store.projects.resolvingSymlinksInPath().path.count + 1))
        let visible = try StudioItem(file: target, relative: relative, parent: parent, room: room)
        if room.isRemote { Task { await self.resume(room) } }
        return visible
    }
    func resume(_ room: Studio) async {
        guard let key = try? lookup(room) else { return }
        _ = await sender.cycle(room: room, token: key, receive: false, limit: 250)
    }
    func copy(_ id: NSFileProviderItemIdentifier, to tmp: URL) throws -> (URL, StudioItem) {
        let item = try item(id)
        guard item.contentType != .folder else { throw NSFileProviderError(.noSuchItem) }
        let target = tmp.appendingPathComponent(UUID().uuidString + "." + item.file.pathExtension)
        try FileManager.default.copyItem(at: item.file, to: target)
        return (target, item)
    }
    func anchor(_ items: [StudioItem]) throws -> NSFileProviderSyncAnchor {
        let versions = Dictionary(uniqueKeysWithValues: items.map { ($0.itemIdentifier.rawValue, $0.fingerprint) })
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let hash = try encoder.encode(versions).sha256
        try store.save("finder." + hash, versions)
        return NSFileProviderSyncAnchor(Data(hash.utf8))
    }
}
final class StudioEnumerator: NSObject, NSFileProviderEnumerator {
    let index: DriveIndex, container: NSFileProviderItemIdentifier
    init(_ index: DriveIndex, _ container: NSFileProviderItemIdentifier) {
        self.index = index
        self.container = container
    }
    func invalidate() {}
    func enumerateItems(for observer: NSFileProviderEnumerationObserver, startingAt page: NSFileProviderPage) {
        do {
            let items = try index.children(container)
            let start = Int(String(decoding: page.rawValue, as: UTF8.self)) ?? 0
            guard start >= 0 && start <= items.count else { throw NSFileProviderError(.pageExpired) }
            let end = min(start + 100, items.count)
            observer.didEnumerate(Array(items[start..<end]))
            observer.finishEnumerating(upTo: end == items.count ? nil : NSFileProviderPage(Data(String(end).utf8)))
        } catch { observer.finishEnumeratingWithError(error) }
    }
    func currentSyncAnchor(completionHandler: @escaping (NSFileProviderSyncAnchor?) -> Void) {
        completionHandler(try? index.anchor(index.children(container)))
    }
    func enumerateChanges(for observer: NSFileProviderChangeObserver, from anchor: NSFileProviderSyncAnchor) {
        do {
            let key = "finder." + String(decoding: anchor.rawValue, as: UTF8.self)
            guard var before = try index.store.read(key, as: [String: String].self) else {
                throw NSFileProviderError(.syncAnchorExpired)
            }
            let items = try index.children(container)
            let updated = items.filter { before.removeValue(forKey: $0.itemIdentifier.rawValue) != $0.fingerprint }
            if !updated.isEmpty { observer.didUpdate(updated) }
            if !before.isEmpty {
                observer.didDeleteItems(withIdentifiers: before.keys.map { NSFileProviderItemIdentifier($0) })
            }
            observer.finishEnumeratingChanges(upTo: try index.anchor(items), moreComing: false)
        } catch { observer.finishEnumeratingWithError(error) }
    }
}
