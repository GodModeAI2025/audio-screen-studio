import FileProvider
import Foundation

private final class Observer: NSObject, NSFileProviderChangeObserver {
    var changed = [NSFileProviderItemIdentifier](), deleted = [NSFileProviderItemIdentifier]()
    var anchor: NSFileProviderSyncAnchor?, failure: Error?
    func didUpdate(_ updatedItems: [NSFileProviderItem]) { changed += updatedItems.map(\.itemIdentifier) }
    func didDeleteItems(withIdentifiers ids: [NSFileProviderItemIdentifier]) { deleted += ids }
    func finishEnumeratingChanges(upTo a: NSFileProviderSyncAnchor, moreComing: Bool) {
        precondition(!moreComing)
        anchor = a
    }
    func finishEnumeratingWithError(_ error: Error) { failure = error }
}
@main struct DriveTest {
    static func main() async throws {
        let root = URL(fileURLWithPath: CommandLine.arguments[1])
        let source = root.appendingPathComponent("Musik.wav")
        let room = Studio.local(title: "Studio · Test", name: "Ton")
        let fm = FileManager.default
        let first = try Journal(root)
        let project = try first.register(room)
        let bytes =
            try Wave.header(bytes: 48000 * 2, rate: 48000)
            + PCMConverter.encode(Signal.pcm(0, length: 48000, rate: 48000))
        try bytes.write(to: source)
        let provider = try DriveIndex(Journal(root))
        let top = try provider.children(.rootContainer)
        try checkStudio(top.count == 1 && top[0].filename == room.directory, "Projekt fehlt.")
        let folder = top[0].itemIdentifier
        let initial = try provider.anchor(provider.children(folder))
        let started = ticksUs()
        let created = try provider.add(source: source, name: "Titelmusik.wav", parent: folder)
        let other = try DriveIndex(Journal(root))
        let enumerator = StudioEnumerator(other, folder)
        let changes = Observer()
        enumerator.enumerateChanges(for: changes, from: initial)
        try checkStudio(
            changes.changed == [created.itemIdentifier] && changes.deleted.isEmpty && changes.failure == nil,
            "Einfügen wurde nicht erkannt.")
        let elapsed = (ticksUs() - started) / 1000
        try checkStudio(elapsed < 5000, "Abgleich zu langsam.")
        let tmp = root.appendingPathComponent("download")
        try fm.createDirectory(at: tmp, withIntermediateDirectories: true)
        let (output, metadata) = try other.copy(created.itemIdentifier, to: tmp)
        try checkStudio(
            try Data(contentsOf: output) == bytes && metadata.filename == "Titelmusik.wav", "Falscher Dateiinhalt.")
        let takes = try first.takes()
        try checkStudio(
            takes.count == 1 && takes.first?.kind == "asset" && takes.first?.closed == true,
            "Import nicht im Journal.")
        let original = try first.data(takes[0].id, first.parts(takes[0].id)[0])
        try checkStudio(bytes == original, "Das Journal enthält nicht das Original.")
        let link = project.appendingPathComponent("Fremde Datei.wav")
        try fm.createSymbolicLink(at: link, withDestinationURL: source)
        try checkStudio(try other.children(folder).count == 1, "Externe Verknüpfung sichtbar.")
        for invalid in ["Titelmusik.wav", "../Kopie.wav", "Nicht-Medium.txt"] {
            let result = try? provider.add(source: source, name: invalid, parent: folder)
            try checkStudio(result == nil, "Import hätte abgewiesen werden müssen.")
        }
        do {
            _ = try provider.add(source: source, name: "Abbruch.wav", parent: folder) { _, _ in
                throw CancellationError()
            }
            throw StudioError("Abgebrochene Datei übernommen.")
        } catch let e as CocoaError where e.code == .userCancelled {}
        _ = try MediaImport.recover(first)
        try checkStudio(
            try first.takes().count == 1
                && !fm.fileExists(atPath: project.appendingPathComponent("Abbruch.wav").path),
            "Abgebrochener Import ist noch aktiv.")
        let hidden = try fm.contentsOfDirectory(atPath: root.path).filter {
            $0.hasPrefix(".import-") || $0.hasPrefix(".visible-")
        }
        try checkStudio(hidden.isEmpty, "Private Importkopie blieb nach Abschluss liegen.")
        print("PASS Abbruch verwirft ausschließlich die ungesendete Kopie. Kein Wiederanlauf.")
        let noChanges = Observer()
        enumerator.enumerateChanges(for: noChanges, from: changes.anchor!)
        try checkStudio(noChanges.changed.isEmpty && noChanges.deleted.isEmpty, "Doppelter Import.")
        try fm.removeItem(at: created.file)
        let deletion = Observer()
        enumerator.enumerateChanges(for: deletion, from: changes.anchor!)
        try checkStudio(
            deletion.changed.isEmpty && deletion.deleted == [created.itemIdentifier], "Löschung übersehen.")
        try checkStudio(try Data(contentsOf: source) == bytes, "Quelle verändert.")
        print(
            "DriveIndex · \(bytes.count) Bytes · Abgleich nach \(elapsed) ms · stabiler Neustart, unveränderte Quelle, Delta und Sperren geprüft. Keine registrierte Finder-Domain."
        )
    }
}
