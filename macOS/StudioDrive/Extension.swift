import FileProvider
import Foundation

final class StudioDriveExtension: NSObject, NSFileProviderReplicatedExtension {
    let domain: NSFileProviderDomain
    let storage: Result<DriveIndex, Error>
    let queue = DispatchQueue(label: "studio.drive")
    private var worker: Task<Void, Never>?
    required init(domain: NSFileProviderDomain) {
        self.domain = domain
        storage = Result {
            guard StudioPaths.usingGroup != nil else { throw NSFileProviderError(.notAuthenticated) }
            return try DriveIndex(Journal(StudioPaths.root()))
        }
        super.init()
        if case .success(let drive) = storage {
            worker = Task {
                repeat {
                    if let recovered = try? MediaImport.recover(drive.store), !recovered.isEmpty {
                        let manager = NSFileProviderManager(for: domain)
                        try? await manager?.signalEnumerator(for: .rootContainer)
                        try? await manager?.signalEnumerator(for: .workingSet)
                    }
                    for room in (try? drive.store.rooms()) ?? [] where room.isRemote {
                        if Task.isCancelled { return }
                        if let pending = try? drive.store.takes(room.id),
                            pending.contains(where: { $0.kind == "asset" && !$0.acked })
                        {
                            await drive.resume(room)
                        }
                    }
                    try? await Task.sleep(for: .seconds(4))
                } while !Task.isCancelled
            }
        }
    }
    func invalidate() {
        worker?.cancel()
        worker = nil
    }
    func enumerator(for containerItemIdentifier: NSFileProviderItemIdentifier, request: NSFileProviderRequest)
        throws -> NSFileProviderEnumerator
    {
        try StudioEnumerator(storage.get(), containerItemIdentifier)
    }
    func item(
        for identifier: NSFileProviderItemIdentifier, request: NSFileProviderRequest,
        completionHandler: @escaping (NSFileProviderItem?, Error?) -> Void
    ) -> Progress {
        let p = Progress(totalUnitCount: 1)
        queue.async {
            defer { p.completedUnitCount = p.totalUnitCount }
            do { completionHandler(try self.storage.get().item(identifier), nil) } catch {
                completionHandler(nil, error)
            }
        }
        return p
    }
    func fetchContents(
        for itemIdentifier: NSFileProviderItemIdentifier, version requestedVersion: NSFileProviderItemVersion?,
        request: NSFileProviderRequest, completionHandler: @escaping (URL?, NSFileProviderItem?, Error?) -> Void
    ) -> Progress {
        let p = Progress(totalUnitCount: 1)
        queue.async {
            defer { p.completedUnitCount = p.totalUnitCount }
            do {
                guard let manager = NSFileProviderManager(for: self.domain) else {
                    throw NSFileProviderError(.providerNotFound)
                }
                let pair = try self.storage.get().copy(itemIdentifier, to: manager.temporaryDirectoryURL())
                completionHandler(pair.0, pair.1, nil)
            } catch { completionHandler(nil, nil, error) }
        }
        return p
    }
    func createItem(
        basedOn itemTemplate: NSFileProviderItem, fields: NSFileProviderItemFields, contents url: URL?,
        options: NSFileProviderCreateItemOptions, request: NSFileProviderRequest,
        completionHandler: @escaping (NSFileProviderItem?, NSFileProviderItemFields, Bool, Error?) -> Void
    ) -> Progress {
        let p = Progress(totalUnitCount: 1)
        queue.async {
            defer { p.completedUnitCount = p.totalUnitCount }
            do {
                guard let url, !p.isCancelled else { throw CocoaError(.userCancelled) }
                let created = try self.storage.get().add(
                    source: url, name: itemTemplate.filename, parent: itemTemplate.parentItemIdentifier
                ) { written, total in
                    if p.isCancelled { throw CancellationError() }
                    p.totalUnitCount = total
                    p.completedUnitCount = written
                }
                completionHandler(created, [], false, nil)
                NSFileProviderManager(for: self.domain)?.signalEnumerator(for: .workingSet) { _ in }
            } catch { completionHandler(nil, [], false, error) }
        }
        return p
    }
    func modifyItem(
        _ item: NSFileProviderItem, baseVersion version: NSFileProviderItemVersion,
        changedFields: NSFileProviderItemFields, contents newContents: URL?,
        options: NSFileProviderModifyItemOptions, request: NSFileProviderRequest,
        completionHandler: @escaping (NSFileProviderItem?, NSFileProviderItemFields, Bool, Error?) -> Void
    ) -> Progress {
        completionHandler(nil, [], false, CocoaError(.fileWriteNoPermission))
        return Progress(totalUnitCount: 0)
    }
    func deleteItem(
        identifier: NSFileProviderItemIdentifier, baseVersion: NSFileProviderItemVersion,
        options: NSFileProviderDeleteItemOptions, request: NSFileProviderRequest,
        completionHandler: @escaping (Error?) -> Void
    ) -> Progress {
        completionHandler(CocoaError(.fileWriteNoPermission))
        return Progress(totalUnitCount: 0)
    }
}
