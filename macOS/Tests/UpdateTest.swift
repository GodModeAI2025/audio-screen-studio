import CryptoKit
import Foundation

@main struct UpdateTest {
    static func main() throws {
        let signer = Curve25519.Signing.PrivateKey()
        let feed = UpdateFeed(
            endpoint: URL(string: "https://studio.example.com/updates.json")!,
            key: signer.publicKey.rawRepresentation, id: "de.godmodeai.aufnahmestudio", version: 42)
        let file = Data("AufnahmeStudio.zip".utf8)
        func signed(_ build: Int = 43, _ host: String = "studio.example.com") throws -> Data {
            let zip = URL(string: "https://" + host + "/AufnahmeStudio.zip")!
            let info = UpdateFeed.Description(
                bundle: feed.id, build: build, url: zip, sha256: file.sha256, size: file.count)
            let json = try JSONEncoder().encode(info)
            return try JSONEncoder().encode(
                UpdateFeed.Envelope(payload: json, signature: signer.signature(for: json)))
        }
        let release = try signed()
        guard let next = try feed.inspect(release) else { throw StudioError("Freigabe fehlt.") }
        try checkStudio(next.build == 43 && next.sha256 == file.sha256, "Metadaten unvollständig.")
        try UpdateFeed.verify(file, matches: next)
        try checkStudio(
            (try? UpdateFeed.verify(file + Data([0]), matches: next)) == nil, "Fremde Datei akzeptiert.")
        try checkStudio(try feed.inspect(signed(42)) == nil, "Identische Version angeboten.")
        try checkStudio(try feed.inspect(signed(2)) == nil, "Alte Version angeboten.")
        try checkStudio(
            (try? feed.inspect(signed(47, "download.example.com"))) == nil, "Fremder Download akzeptiert.")
        let parsed = try JSONDecoder().decode(UpdateFeed.Envelope.self, from: release)
        let stale = try JSONEncoder().encode(
            UpdateFeed.Envelope(payload: parsed.payload + Data([32]), signature: parsed.signature))
        try checkStudio((try? feed.inspect(stale)) == nil, "Geänderte Freigabe akzeptiert.")
        print(
            "Update · signierter Build und Datei bestätigt. Abweichende Daten, Falschziel und ältere Builds abgewiesen."
        )
    }
}
