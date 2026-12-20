import AVFoundation
import CryptoKit
import Foundation

struct TrackFile: Identifiable, Codable, Hashable, Sendable {
    let member: String, name: String, lane: Lane, file: String, atUs: Int64, durationUs: Int64
    var id: String { file }
}
struct Album: Codable, Sendable {
    let id: String, title: String, start: Int64
    var tracks: [TrackFile]
    let note: String
    // Older projects can contain several guests sharing a display name.
    // Number people once, including audio-only guests, across all sources.
    func displayName(_ track: TrackFile) -> String {
        var ids = [String]()
        for t in tracks where t.name == track.name && !ids.contains(t.member) {
            ids.append(t.member)
        }
        guard ids.count > 1, let i = ids.firstIndex(of: track.member) else { return track.name }
        return track.name + " · " + String(i + 1)
    }
}
enum MediaExport {
    private static let fm = FileManager.default
    // Finder and external editors may replace an exported file. Compare the
    // finished file (including its container), not only the source chunk IDs.
    private static func fileDigest(_ url: URL) throws -> String {
        let attributes = try url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
        try checkStudio(
            attributes.isRegularFile == true && attributes.isSymbolicLink != true, "Keine reguläre Exportdatei.")
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hash = SHA256()
        while let block = try handle.read(upToCount: 1_048_576), !block.isEmpty {
            try Task.checkCancellation()
            hash.update(data: block)
        }
        return hash.finalize().map { String(format: "%02x", $0) }.joined()
    }
    static func render(_ id: String, store: Journal) async throws -> Album {
        let t = try store.take(id)
        try checkStudio(t.closed && t.total > 0, "Die Aufnahme läuft noch oder enthält keine Daten.")
        let names = try store.roster(id)
        let parts = try store.parts(id)
        let dir = try store.directory(t)
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        try StudioPaths.writable(dir, reserve: 2_000_000_000 + Int64(parts.reduce(0) { $0 + $1.size }))
        var album = Album(id: id, title: t.title, start: t.start, tracks: [], note: t.note)
        let work = store.root.appendingPathComponent(".Export-" + UUID().uuidString)
        try fm.createDirectory(at: work, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: work) }
        for member in Set(parts.map(\.member)).sorted() {
            for lane in Lane.allCases {
                let clips = parts.filter { $0.member == member && $0.track == lane }
                guard let first = clips.first, let last = clips.last else { continue }
                let name = names[member] ?? "Gast"
                let format = first.format
                try checkStudio(MediaImport.formats.contains(format), "Nicht unterstütztes Format.")
                let stem =
                    lane == .asset
                    ? StudioPaths.safe((t.title as NSString).deletingPathExtension)
                    : "\(StudioPaths.safe(name)) · \(lane.label) · \(member.prefix(6))"
                let identity = Data((member + lane.rawValue + clips.map(\.sha).joined()).utf8).sha256
                let base = "\(stem) · \(identity.prefix(8)).\(format)"
                let destination = dir.appendingPathComponent(base)
                var out = destination
                let known: [String: String] = try store.read("output." + id, as: [String: String].self) ?? [:]
                let digestKey = "fileHash." + id + "." + identity
                if let cached = known[identity], cached == StudioPaths.safe(cached, max: 180),
                    let expected = try store.read(digestKey, as: String.self),
                    (try? fileDigest(dir.appendingPathComponent(cached))) == expected
                {
                    out = dir.appendingPathComponent(cached)
                } else {
                    let tmp = work.appendingPathComponent(base)
                    if format == "mov" && lane != .asset {
                        try await movie(id, clips, store, work, tmp)
                    } else {
                        try concatenate(id, clips, store, tmp, pcm: lane == .audio && format == "wav")
                    }
                    if fm.fileExists(atPath: out.path) {
                        out = dir.appendingPathComponent(stem + " · " + UUID().uuidString.prefix(8) + "." + format)
                    }
                    let sum = try fileDigest(tmp)
                    try fm.moveItem(at: tmp, to: out)
                    var saved = known
                    saved[identity] = out.lastPathComponent
                    try store.db.transaction {
                        try store.save("output." + id, saved)
                        try store.save(digestKey, sum)
                    }
                }
                album.tracks.append(
                    TrackFile(
                        member: member, name: name, lane: lane, file: out.lastPathComponent, atUs: first.atUs,
                        durationUs: last.endUs - first.atUs))
            }
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        try encoder.encode(album).write(to: dir.appendingPathComponent("Spuren.json"), options: .atomic)
        try store.save("album." + id, album)
        try store.exportFinished(id, expected: parts.count)
        return album
    }
    static func concatenate(_ id: String, _ parts: [Part], _ store: Journal, _ file: URL, pcm: Bool) throws {
        try checkStudio(fm.createFile(atPath: file.path, contents: nil), "Datei kann nicht angelegt werden.")
        let handle = try FileHandle(forWritingTo: file)
        defer { try? handle.close() }
        var rate = 0
        if pcm, let first = parts.first {
            rate = try Wave.rate(store.data(id, first))
            let size = parts.reduce(0) { $0 + $1.size - 44 }
            try handle.write(contentsOf: Wave.header(bytes: size, rate: rate))
        }
        for (i, p) in parts.enumerated() {
            try Task.checkCancellation()
            try checkStudio(p.seq == i, "Die Spur enthält eine Lücke.")
            let data = try store.data(id, p)
            if pcm {
                try checkStudio(try Wave.rate(data) == rate, "Inkonsistente Abtastrate.")
                try handle.write(contentsOf: data.dropFirst(44))
            } else {
                try handle.write(contentsOf: data)
            }
        }
        try handle.synchronize()
    }
    static func movie(_ id: String, _ parts: [Part], _ store: Journal, _ work: URL, _ out: URL) async throws {
        let composition = AVMutableComposition()
        guard
            let track = composition.addMutableTrack(
                withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
        else { throw StudioError("Videospur kann nicht erzeugt werden.") }
        var cursor = CMTime.zero
        for p in parts {
            try Task.checkCancellation()
            let file = work.appendingPathComponent(UUID().uuidString + ".mov")
            try store.data(id, p).write(to: file)
            let asset = AVURLAsset(url: file)
            guard let source = try await asset.loadTracks(withMediaType: .video).first else {
                throw StudioError("Bilddaten fehlen.")
            }
            let range = try await source.load(.timeRange)
            let expected = CMTime(value: p.atUs - parts[0].atUs, timescale: 1_000_000)
            if expected.seconds - cursor.seconds > 0.15 { cursor = expected }
            try track.insertTimeRange(range, of: source, at: cursor)
            cursor = CMTimeAdd(cursor, range.duration)
        }
        guard let exporter = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetPassthrough)
        else { throw StudioError("Videoexport nicht verfügbar.") }
        try await exporter.export(to: out, as: .mov)
    }
    static func extract(_ source: URL, from: Double, until: Double, to destination: URL) async throws {
        let folder = destination.deletingLastPathComponent()
        let temporary = folder.appendingPathComponent(".cut-" + UUID().uuidString + "." + destination.pathExtension)
        defer { try? fm.removeItem(at: temporary) }
        try await encodeRange(source, from: from, until: until, to: temporary)
        // Publish only after the writer is closed and never replace an existing edit.
        try fm.moveItem(at: temporary, to: destination)
    }
    private static func encodeRange(_ source: URL, from: Double, until: Double, to destination: URL) async throws {
        let asset = AVURLAsset(url: source)
        let seconds = try await asset.load(.duration).seconds
        try checkStudio(
            from.isFinite && until.isFinite && from >= 0 && until > from && until <= seconds + 0.001,
            "Schnittpunkte liegen außerhalb der Spur.")
        if destination.pathExtension.lowercased() == "wav" {
            let input = try AVAudioFile(forReading: source)
            let format = input.processingFormat
            let first = AVAudioFramePosition((from * format.sampleRate).rounded())
            // Fragmented browser AAC can report a rounded container duration.
            // A full-track edit must include every frame the decoder exposes.
            let last =
                until >= seconds - 0.000001
                ? input.length : min(input.length, AVAudioFramePosition((until * format.sampleRate).rounded()))
            try checkStudio(first >= 0 && last > first, "Der Ausschnitt ist kürzer als ein Sample.")
            if format.channelCount == 1, source.pathExtension.lowercased() == "wav" {
                let reader = try FileHandle(forReadingFrom: source)
                defer { try? reader.close() }
                if let original = try reader.read(upToCount: 44),
                    original == (try Wave.header(bytes: Int(input.length * 2), rate: Int(format.sampleRate)))
                {
                    try checkStudio(
                        fm.createFile(
                            atPath: destination.path,
                            contents: try Wave.header(bytes: Int(last - first) * 2, rate: Int(format.sampleRate))),
                        "Schnittdatei nicht verfügbar.")
                    let writer = try FileHandle(forWritingTo: destination)
                    defer { try? writer.close() }
                    try writer.seekToEnd()
                    try reader.seek(toOffset: UInt64(first) * 2 + 44)
                    var left = Int(last - first) * 2
                    while left > 0 {
                        guard let data = try reader.read(upToCount: min(left, 1_048_576)), !data.isEmpty else {
                            throw StudioError("Tonspur ist unvollständig.")
                        }
                        try writer.write(contentsOf: data)
                        left -= data.count
                    }
                    try writer.synchronize()
                    return
                }
            }
            guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 32768) else {
                throw StudioError("Audiopuffer nicht verfügbar.")
            }
            input.framePosition = first
            let out = try AVAudioFile(
                forWriting: destination,
                settings: [
                    AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: format.sampleRate,
                    AVNumberOfChannelsKey: format.channelCount, AVLinearPCMIsFloatKey: false,
                    AVLinearPCMBitDepthKey: 24, AVLinearPCMIsBigEndianKey: false,
                    AVLinearPCMIsNonInterleaved: false,
                ])
            while input.framePosition < last {
                try input.read(into: buffer, frameCount: AVAudioFrameCount(min(32768, last - input.framePosition)))
                try checkStudio(buffer.frameLength > 0, "Unerwartetes Ende der Tonspur.")
                try out.write(from: buffer)
            }
            return
        }
        let video = try await !asset.loadTracks(withMediaType: .video).isEmpty
        guard
            let exporter = AVAssetExportSession(
                asset: asset, presetName: video ? AVAssetExportPresetHighestQuality : AVAssetExportPresetAppleM4A)
        else { throw StudioError("Für dieses Format ist nur der Originalexport verfügbar.") }
        exporter.timeRange = CMTimeRange(
            start: VoiceFile.position(from),
            end: VoiceFile.position(min(until, seconds)))
        try await exporter.export(to: destination, as: video ? .mov : .m4a)
    }
}
