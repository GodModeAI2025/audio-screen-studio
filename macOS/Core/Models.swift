import CryptoKit
import Foundation

struct StudioError: LocalizedError, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
    var errorDescription: String? { description }
}

func checkStudio(_ condition: Bool, _ why: String) throws {
    if !condition { throw StudioError(why) }
}

extension Data {
    var sha256: String { SHA256.hash(data: self).map { String(format: "%02x", $0) }.joined() }
    var base64url: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}
enum StudioPaths {
    static let group = "group.de.godmodeai.aufnahmestudio"
    static var usingGroup: URL? {
        guard Bundle.main.object(forInfoDictionaryKey: "StudioSharedStorage") as? String == "YES" else {
            return nil
        }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    }
    static func root() throws -> URL {
        #if DEBUG
        if let location = ProcessInfo.processInfo.environment["STUDIO_TEST_ROOT"], location.hasPrefix("/"),
            location.contains("studio-"), ProcessInfo.processInfo.arguments.contains("--studio-test")
        {
            return URL(fileURLWithPath: location, isDirectory: true)
        }
        #endif
        if Bundle.main.object(forInfoDictionaryKey: "StudioSharedStorage") as? String == "YES" {
            guard let url = usingGroup else {
                throw StudioError("Die gemeinsame Ablage ist nicht verfügbar. Signatur und App-Gruppe prüfen.")
            }
            return url.appendingPathComponent("StudioData")
        }
        return try FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true
        )
        .appendingPathComponent("de.godmodeai.aufnahmestudio")
    }
    static func safe(_ raw: String, max: Int = 68) -> String {
        let cleaned = raw.unicodeScalars.map {
            "/:\\\n\r\t".unicodeScalars.contains($0) || CharacterSet.controlCharacters.contains($0)
                ? "-" : String($0)
        }.joined()
        let stem = cleaned.trimmingCharacters(in: CharacterSet(charactersIn: " .")).prefix(max)
        return stem.isEmpty ? "Aufnahme" : String(stem)
    }
    static func writable(_ url: URL, reserve: Int64 = 2_000_000_000) throws {
        let keys: Set<URLResourceKey> = [.volumeAvailableCapacityForImportantUsageKey, .volumeAvailableCapacityKey]
        let stats = try url.resourceValues(forKeys: keys)
        let possible = [
            stats.volumeAvailableCapacityForImportantUsage, stats.volumeAvailableCapacity.map(Int64.init),
        ]
        try checkCapacity(possible.compactMap { $0 }.min() ?? 0, reserve: reserve)
    }
    static func checkCapacity(_ free: Int64, reserve: Int64 = 2_000_000_000) throws {
        try checkStudio(
            free >= 2_000_000_000, "Weniger als 2 GB verfügbar. Die bisherigen Abschnitte bleiben gesichert.")
        try checkStudio(
            free >= reserve, "Der Vorgang würde zu wenig Platz für die Aufnahme lassen. Bitte Speicher freigeben.")
    }
}

struct AccessKey: Codable, Equatable, Sendable {
    let room: String
    let member: String
    let role: String
    let token: String
    var invite: String?
}
struct Studio: Codable, Identifiable, Equatable, Sendable {
    let id: String
    var title: String
    let member: String
    let name: String
    let role: String
    let origin: String
    var isRemote: Bool { !origin.isEmpty }
    var directory: String { "\(StudioPaths.safe(title)) · \(id.prefix(8))" }
    static func local(title: String, name: String) -> Studio {
        Studio(
            id: UUID().uuidString.lowercased(), title: title, member: UUID().uuidString.lowercased(), name: name,
            role: "host", origin: "")
    }
}
enum Lane: String, Codable, CaseIterable, Sendable {
    case audio, video, screen, asset
    var label: String {
        switch self {
        case .audio: "Ton"
        case .video: "Kamera"
        case .screen: "Bildschirm"
        case .asset: "Import"
        }
    }
}
struct Part: Codable, Equatable, Sendable {
    let member: String
    let track: Lane
    let seq: Int
    let pos: Int64
    let size: Int
    let sha: String
    let atUs: Int64
    let durationUs: Int64
    let format: String
    var endUs: Int64 { atUs + durationUs }
}
struct Person: Codable, Identifiable, Sendable {
    let id: String
    let name: String
    let role: String
    var complete: Int?
    var interrupted: Int?
    var online: Bool?
    var mediaReady: Bool?
    var pendingMedia: Bool?
    var consent: Int?
    var admitted: Int?
}
struct Manifest: Codable, Identifiable, Sendable {
    let id: String
    let room: String
    let title: String
    let start: Int64
    let stop: Int64?
    let kind: String
    let complete: Bool
    let people: [Person]
    var chunks: [Part]?
    var finalized: Bool { stop != nil && !people.isEmpty && people.allSatisfy { $0.complete == 1 } }
    var incompleteNames: [String] { people.filter { $0.interrupted == 1 }.map(\.name) }
}
struct Take: Codable, Identifiable, Sendable {
    let id: String
    let room: String
    let title: String
    let start: Int64
    let kind: String
    let state: String
    let note: String
    let exported: Bool
    let pending: Int
    let sent: Int
    let total: Int
    var interrupted: Bool { state == "partial" || state == "sentPartial" }
    var closed: Bool { state != "writing" }
    var acked: Bool { state == "sent" || state == "sentPartial" }
    var fileName: String {
        let date = Date(timeIntervalSince1970: Double(start) / 1000)
        let df = DateFormatter()
        df.locale = Locale(identifier: "en_US_POSIX")
        df.timeZone = TimeZone(secondsFromGMT: 0)
        df.dateFormat = "yyyy-MM-dd HH.mm.ss"
        return "\(df.string(from:date)) · \(StudioPaths.safe(title)) · \(id.prefix(8))"
    }
}
func clockMS() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
func ticksUs() -> Int64 { Int64(DispatchTime.now().uptimeNanoseconds / 1000) }
