import AVFoundation
import Foundation

// A read-only edit starts at the earliest included source. Never concatenate
// independent voices or derive their offset from file creation times.
final class PodcastMix: @unchecked Sendable {
    private let movie: AVComposition
    private let sources: [VoiceFile]
    private let speakers: [String: CMPersistentTrackID]
    let duration: Double
    var hasImage: Bool { pictureRange != nil }
    let pictureRange: CMTimeRange?

    private init(
        _ asset: AVComposition, sources: [VoiceFile], lanes: [String: CMPersistentTrackID], duration: Double,
        picture: CMTimeRange?
    ) {
        movie = asset
        self.sources = sources
        speakers = lanes
        self.duration = duration
        pictureRange = picture
    }
    static func prepare(_ voices: [TrackFile], picture: TrackFile? = nil, folder: URL) async throws -> PodcastMix {
        try checkStudio(
            !voices.isEmpty && voices.count <= 4 && voices.allSatisfy { $0.lane == .audio },
            "Für die Mischung werden eine bis vier Tonspuren benötigt.")
        if let picture {
            try checkStudio(
                [Lane.video, .screen].contains(picture.lane), "Wähle eine Kamera- oder Bildschirmspur.")
        }
        let chosen = voices + (picture.map { [$0] } ?? [])
        let first = chosen.map(\.atUs).min() ?? 0
        let result = AVMutableComposition()
        var ids = [String: CMPersistentTrackID]()
        var sources = [VoiceFile]()
        var end = CMTime.zero
        var pictureRange: CMTimeRange?
        for item in chosen {
            try Task.checkCancellation()
            try checkStudio(item.atUs >= 0 && item.file == StudioPaths.safe(item.file, max: 180), "Ungültige Spur.")
            let url = folder.appendingPathComponent(item.file)
            let info = try url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            try checkStudio(
                info.isRegularFile == true && info.isSymbolicLink != true,
                "Originalspur fehlt. Sichere die Spuren in Aufnahmen erneut.")
            let source = AVURLAsset(url: url)
            let type: AVMediaType = item.lane == .audio ? .audio : .video
            guard let input = try await source.loadTracks(withMediaType: type).first,
                let lane = result.addMutableTrack(
                    withMediaType: type, preferredTrackID: kCMPersistentTrackID_Invalid)
            else {
                throw StudioError(
                    "\(item.name) · \(item.lane.label) ist auf diesem Mac nicht lesbar. Die Einzelspuren bleiben verfügbar."
                )
            }
            let original = try await input.load(.timeRange)
            try checkStudio(
                original.duration.isNumeric && original.duration.seconds > 0, "Die Spur von \(item.name) ist leer.")
            let offset = CMTime(value: item.atUs - first, timescale: 1_000_000)
            let begin = type == .audio ? VoiceFile.aligned(offset) : offset
            try lane.insertTimeRange(original, of: input, at: begin)
            var effective = original.duration
            if type == .audio {
                ids[item.id] = lane.trackID
                // A browser AAC track may describe an edit list longer or shorter
                // than the PCM output after the codec's encoder delay.
                if let file = try? AVAudioFile(forReading: url), file.length > 0 {
                    effective = CMTime(value: file.length, timescale: Int32(file.processingFormat.sampleRate))
                }
                effective = VoiceFile.aligned(effective)
                sources.append(
                    VoiceFile(
                        source: source, track: input, range: original, name: item.id,
                        startFrame: VoiceFile.frames(begin), frameCount: VoiceFile.frames(effective)))
            } else {
                pictureRange = CMTimeRange(start: begin, duration: original.duration)
                lane.preferredTransform = try await input.load(.preferredTransform)
            }
            end = CMTimeMaximum(end, CMTimeAdd(begin, effective))
        }
        try checkStudio(
            ids.count == voices.count && end.seconds.isFinite && end.seconds > 0,
            "Die Mischung ist nicht eindeutig.")
        guard let asset = result.copy() as? AVComposition else {
            throw StudioError("Die Spuren konnten nicht angeordnet werden.")
        }
        return PodcastMix(asset, sources: sources, lanes: ids, duration: end.seconds, picture: pictureRange)
    }

    private func gain(_ name: String, _ inputs: [String: Double]) -> Float {
        let raw = inputs[name] ?? 1
        let value = raw.isFinite ? max(0, min(1, raw)) : 0
        return Float(value / Double(speakers.count))
    }
    private func levels(_ inputs: [String: Double]) -> AVAudioMix {
        let mix = AVMutableAudioMix()
        // Reserve headroom for every source. Muting one person must not
        // change anyone else's volume, even while previewing the mix.
        mix.inputParameters = speakers.map { name, id in
            let params = AVMutableAudioMixInputParameters()
            params.trackID = id
            params.setVolume(gain(name, inputs), at: .zero)
            return params
        }
        return mix
    }
    @MainActor func playerItem(volumes: [String: Double]) -> AVPlayerItem {
        let item = AVPlayerItem(asset: movie)
        item.audioMix = levels(volumes)
        return item
    }
    @MainActor func update(_ item: AVPlayerItem, volumes: [String: Double]) {
        item.audioMix = levels(volumes)
    }

    func export(from: Double, until: Double, volumes: [String: Double], to url: URL) async throws {
        try checkStudio(
            from.isFinite && until.isFinite && from >= 0 && until > from && until <= duration + 0.000001,
            "Prüfe Anfang und Ende der Mischung.")
        try checkStudio(speakers.keys.contains { (volumes[$0] ?? 1) > 0 }, "Alle Stimmen sind stumm.")
        let start = VoiceFile.position(from)
        let end = VoiceFile.position(until)
        let range = CMTimeRange(start: start, end: end)
        try checkStudio(range.duration.value > 0, "Wähle einen längeren Ausschnitt.")
        let dir = url.deletingLastPathComponent()
        let ext = hasImage ? "mov" : "wav"
        try checkStudio(url.pathExtension == ext, "Zielformat stimmt nicht.")
        let temporary = dir.appendingPathComponent(".mix-" + UUID().uuidString + "." + ext)
        defer { try? FileManager.default.removeItem(at: temporary) }
        try StudioPaths.writable(dir, reserve: 2_000_000_000 + range.duration.value * 2)
        let gains = Dictionary(uniqueKeysWithValues: speakers.keys.map { ($0, gain($0, volumes)) })
        if let pictureRange {
            let available = CMTimeRangeGetIntersection(pictureRange, otherRange: range)
            try checkStudio(
                available.duration.seconds > 0,
                "Die gewählte Bildspur enthält in diesem Ausschnitt kein Bild. Passe die Schnittpunkte an.")
            let sound = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".wav")
            defer { try? FileManager.default.removeItem(at: sound) }
            try await VoiceRender.write(sources, from: start.value, until: end.value, levels: gains, url: sound)
            let audio = AVURLAsset(url: sound)
            let result = AVMutableComposition()
            guard let input = try await audio.loadTracks(withMediaType: .audio).first,
                let video = try await movie.loadTracks(withMediaType: .video).first,
                let bed = result.addMutableTrack(
                    withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid),
                let picture = result.addMutableTrack(
                    withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
            else { throw StudioError("Die Filmspuren konnten nicht angelegt werden.") }
            try bed.insertTimeRange(CMTimeRange(start: .zero, duration: range.duration), of: input, at: .zero)
            try picture.insertTimeRange(available, of: video, at: CMTimeSubtract(available.start, start))
            picture.preferredTransform = try await video.load(.preferredTransform)
            guard let session = AVAssetExportSession(asset: result, presetName: AVAssetExportPresetHighestQuality)
            else {
                throw StudioError("Für dieses Bild ist keine Filmdatei verfügbar.")
            }
            try await session.export(to: temporary, as: .mov)
        } else {
            try await VoiceRender.write(sources, from: start.value, until: end.value, levels: gains, url: temporary)
        }
        try Task.checkCancellation()
        try FileManager.default.moveItem(at: temporary, to: url)
    }
}
