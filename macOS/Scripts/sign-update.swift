// Manual release task. Supply the Ed25519 secret outside the checkout.
// The program never prints private material or publishes a release.
import CryptoKit
import Foundation

struct Manifest: Encodable { let bundle: String, build: Int, url: URL, sha256: String, size: Int }
struct Envelope: Encodable { let payload: Data, signature: Data }
struct Invalid: Error { let reason: String }
func generate() throws {
    let args = Array(CommandLine.arguments.dropFirst())
    guard args.count == 5, let version = Int(args[0]), version > 0, let url = URL(string: args[1]),
        url.scheme == "https", url.host != nil, url.user == nil, url.password == nil, url.pathExtension == "zip"
    else {
        throw Invalid(reason: "Aufruf mit Buildnummer, HTTPS-URL, Archiv, Schlüsseldatei und neuer Feed-Datei.")
    }
    let file = try Data(contentsOf: URL(fileURLWithPath: args[2]), options: .mappedIfSafe)
    guard file.count > 0, file.count < 512 * 1024 * 1024 else { throw Invalid(reason: "Archiv zu groß oder leer.") }
    let key = try Curve25519.Signing.PrivateKey(rawRepresentation: Data(contentsOf: URL(fileURLWithPath: args[3])))
    let description = Manifest(
        bundle: "de.godmodeai.aufnahmestudio", build: version, url: url,
        sha256: SHA256.hash(data: file).map { String(format: "%02x", $0) }.joined(), size: file.count)
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    let body = try encoder.encode(description)
    let signed = Envelope(payload: body, signature: try key.signature(for: body))
    try encoder.encode(signed).write(to: URL(fileURLWithPath: args[4]), options: .withoutOverwriting)
    print("Öffentlicher Prüfschlüssel", key.publicKey.rawRepresentation.base64EncodedString())
}

do { try generate() } catch {
    let message = (error as? Invalid)?.reason ?? "Signatur nicht erstellt. Eingaben und Ausgabepfad prüfen."
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}
