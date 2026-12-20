import CryptoKit
import Foundation

struct UpdateFeed: Sendable {
    struct Description: Codable {
        let bundle: String, build: Int, url: URL, sha256: String, size: Int
    }
    struct Envelope: Codable {
        let payload: Data
        let signature: Data
    }
    let endpoint: URL
    let key: Data
    let id: String
    let version: Int
    static var configured: UpdateFeed? {
        let bundle = Bundle.main
        guard let raw = bundle.object(forInfoDictionaryKey: "StudioUpdateFeed") as? String,
            let url = URL(string: raw), url.scheme == "https", url.host != nil,
            let base64 = bundle.object(forInfoDictionaryKey: "StudioEd25519Key") as? String,
            let key = Data(base64Encoded: base64), key.count == 32, let id = bundle.bundleIdentifier,
            let v = bundle.object(forInfoDictionaryKey: "CFBundleVersion") as? String, let build = Int(v)
        else { return nil }
        return UpdateFeed(endpoint: url, key: key, id: id, version: build)
    }
    func inspect(_ data: Data) throws -> Description? {
        try checkStudio(data.count <= 65536, "Ungültige Updatebeschreibung.")
        let envelope = try JSONDecoder().decode(Envelope.self, from: data)
        let publicKey = try Curve25519.Signing.PublicKey(rawRepresentation: key)
        try checkStudio(
            publicKey.isValidSignature(envelope.signature, for: envelope.payload), "Update-Signatur ungültig.")
        let d = try JSONDecoder().decode(Description.self, from: envelope.payload)
        try checkStudio(
            d.bundle == id && d.url.scheme == "https" && d.url.host == endpoint.host && d.url.port == endpoint.port
                && d.url.user == nil && d.url.password == nil && d.url.pathExtension == "zip" && d.size > 0
                && d.size < 512 * 1024 * 1024 && d.sha256.count == 64, "Fremdes oder ungültiges Update.")
        return d.build > version ? d : nil
    }
    func check() async throws -> Description? {
        let (data, reply) = try await Service.session.data(from: endpoint)
        try checkStudio((reply as? HTTPURLResponse)?.statusCode == 200, "Aktualisierungsdienst nicht erreichbar.")
        return try inspect(data)
    }
    static func verify(_ data: Data, matches d: Description) throws {
        try checkStudio(
            data.count == d.size && data.sha256 == d.sha256, "Die Datei passt nicht zur signierten Freigabe.")
    }
    func fetch(_ d: Description, to out: URL) async throws {
        let (source, reply) = try await Service.session.download(from: d.url)
        defer { try? FileManager.default.removeItem(at: source) }
        let data = try Data(contentsOf: source, options: .mappedIfSafe)
        try checkStudio((reply as? HTTPURLResponse)?.statusCode == 200, "Download nicht verfügbar.")
        try Self.verify(data, matches: d)
        try data.write(to: out, options: [.withoutOverwriting])
    }
}
