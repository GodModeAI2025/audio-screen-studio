import FileProvider
import Foundation

// Three independent processes use one temporary app group substitute. Exercise
// the provider's real storage and HTTP paths without installing a Finder domain.
@main struct DriveSyncTest {
    static func main() async throws {
        let dir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let journal = try Journal(dir.appendingPathComponent("Shared"))
        struct Input: Decodable { let room: Studio, key: String }
        let input = try JSONDecoder().decode(Input.self, from: FileHandle.standardInput.readDataToEndOfFile())
        let room = input.room
        let key = input.key
        let drive = DriveIndex(journal, lookup: { current in current == room ? key : nil })
        let source = dir.appendingPathComponent("Intro.wav")
        switch CommandLine.arguments[2] {
        case "register":
            try journal.register(room)
            try checkStudio(try journal.takes().isEmpty, "Erwartete ein leeres Projekt.")
        case "webAudio":
            let clip = dir.appendingPathComponent("Vorspann.weba")
            let parent = try drive.children(.rootContainer)[0].itemIdentifier
            let item = try drive.add(source: clip, name: "Vorspann.weba", parent: parent)
            try checkStudio(item.filename == "Vorspann.weba", "Name des Gastimports fehlt.")
            guard let take = try journal.takes().first(where: { $0.title == "Vorspann.weba" }) else {
                throw StudioError("Kein lokaler Gastimport.")
            }
            for _ in 0..<18 {
                await drive.resume(room)
                if try journal.take(take.id).acked { break }
                try await Task.sleep(for: .milliseconds(140))
            }
            try checkStudio(
                try journal.take(take.id).acked, "Der Dienst hat das Audioformat der Browsergäste nicht bestätigt.")
            let service = try Service(room.origin, token: key)
            let bytes = try await service.request("media/\(take.id)/\(room.member)/asset/0")
            try checkStudio(try bytes == Data(contentsOf: clip), "Die WebA-Kopie des Dienstes ist verändert.")
            print(
                "PASS WebA des Browsergasts über das Finder-Projekt unverändert übertragen und wieder heruntergeladen."
            )
        case "interrupt":
            let parent = try drive.children(.rootContainer)[0].itemIdentifier
            _ = try drive.add(source: source, name: "Fortsetzung.wav", parent: parent) { n, total in
                precondition(n == 2 * 1024 * 1024 && n < total)
                FileHandle.standardOutput.write(Data("Erster Abschnitt gesichert\n".utf8))
                raise(SIGSTOP)
            }
            throw StudioError("Die geplante Unterbrechung wurde nicht ausgelöst.")
        case "parallel":
            let completed = try MediaImport.recover(journal)
            try checkStudio(completed.isEmpty, "Ein aktiver Import wurde übernommen.")
            await drive.resume(room)
            print("PASS Der aktive Anbieter behält den Import. Keine unvollständige Datei übertragen.")
        case "recover":
            let old = try journal.takes().first { $0.title == "Fortsetzung.wav" }!
            try checkStudio(old.total == 1 && !old.closed, "Erster Abschnitt fehlt.")
            let found = try MediaImport.recover(journal)
            try checkStudio(
                found.count == 1 && found[0].id == old.id && found[0].total == 3 && found[0].closed,
                "Wiederanlauf nicht eindeutig.")
            let files = try drive.children(drive.children(.rootContainer)[0].itemIdentifier)
            let dest = files.first { $0.filename == "Fortsetzung.wav" }!
            let reference = dir.appendingPathComponent("Original.wav")
            try checkStudio(
                try Data(contentsOf: dest.file) == Data(contentsOf: reference),
                "Die geänderte Quelle wurde erneut geöffnet.")
            try checkStudio(try MediaImport.recover(journal).isEmpty, "Import wurde wiederholt.")
            await drive.resume(room)
            let done = try journal.take(old.id)
            try checkStudio(done.acked && done.sent == 3, "Wiederaufnahme nicht vollständig quittiert.")
            print(
                "PASS Nach Prozessabbruch ab Abschnitt 2 fortgesetzt. Private Kopie, Finder-Abbild und Upload vollständig."
            )
        case "copy":
            let folders = try drive.children(.rootContainer)
            try checkStudio(
                folders.count == 1 && folders[0].filename == room.directory, "Das gemeinsame Projekt fehlt.")
            let t = ticksUs()
            let file = try drive.add(source: source, name: "Intro.wav", parent: folders[0].itemIdentifier)
            let take = try journal.takes()[0]
            try checkStudio(
                take.pending == 3 && take.total == 3 && take.closed, "Die Datei fehlt in der Warteschlange.")
            let fresh = DriveIndex(try Journal(journal.root), lookup: { _ in nil })
            let media = try fresh.children(folders[0].itemIdentifier)
            try checkStudio(
                media.count == 1 && media[0].itemIdentifier == file.itemIdentifier,
                "Keine Aktualisierung in der zweiten Instanz.")
            let ms = (ticksUs() - t) / 1000
            try checkStudio(ms < 5000, "Dateiübernahme zu langsam.")
            let tmp = dir.appendingPathComponent("Desktop")
            try FileManager.default.createDirectory(at: tmp, withIntermediateDirectories: true)
            let pair = try fresh.copy(file.itemIdentifier, to: tmp)
            try checkStudio(
                try Data(contentsOf: pair.0) == Data(contentsOf: source), "Heruntergeladene Datei verändert.")
            print(
                "PASS Getrennte Instanz bei geschlossenem Studio. Projekt aktualisiert nach \(ms) ms. Original und Datei aus dem Anbieter sind bytegleich."
            )
        case "resume":
            try checkStudio(
                try journal.takes().count == 1 && journal.takes()[0].pending == 3,
                "Warteschlange vor Wiederanlauf stimmt nicht.")
            await drive.resume(room)
            let take = try journal.takes()[0]
            try checkStudio(take.acked && take.sent == 3 && take.pending == 0, "Übertragung nicht quittiert.")
            await drive.resume(room)
            let service = try Service(room.origin, token: key)
            let takes: [Manifest] = try await service.get("archive")
            try checkStudio(
                takes.count == 1 && takes[0].complete && takes[0].id == take.id,
                "Doppelter oder unbestätigter Anhang.")
            let result: Manifest = try await service.get("takes/" + take.id)
            var all = Data()
            for chunk in result.chunks ?? [] {
                let b = try await service.request("media/\(result.id)/\(room.member)/asset/\(chunk.seq)")
                try checkStudio(b.sha256 == chunk.sha, "Übertragung verändert.")
                all.append(b)
            }
            try checkStudio(try all == Data(contentsOf: source), "Remote-Kopie unterscheidet sich.")
            print(
                "PASS Nach Dienst- und Prozessneustart alle \(all.count) Bytes in drei Abschnitten abgeholt. Kein Duplikat."
            )
        default: throw StudioError("Unbekannter Test.")
        }
    }
}
