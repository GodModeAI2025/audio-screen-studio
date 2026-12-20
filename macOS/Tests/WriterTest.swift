import AVFoundation
import Foundation

@main struct WriterTest {
    static func main() async throws {
        let dir = URL(fileURLWithPath: CommandLine.arguments[1])
        let j = try Journal(dir)
        let r = Studio.local(title: "Schnittprobe", name: "Nia")
        _ = try j.register(r)
        let id = UUID().uuidString
        try j.start(r, id: id, title: "Rohspuren", start: clockMS())
        let a = AudioWriter(journal: j, take: id, member: r.member, rate: 48000, offsetUs: 95123)
        let v = VideoWriter(journal: j, take: id, member: r.member, lane: .video)
        let ring = asCreate(1 << 18)!
        defer { asDestroy(ring) }
        let converter = try PCMConverter(from: 48000, to: 48000)
        var ref = Data()
        var got = Data()
        let rms = try (0..<120).map { i -> Double in
            asMute(ring, i >= 30 && i < 60)
            let signal = Signal.pcm(i * 1600, length: 1600)
            let count = asPush(ring, signal, 1600, Int64(i * 1600))
            precondition(count == 1600)
            var back = [Float](repeating: 0, count: 1600)
            precondition(asPop(ring, &back, 1600) == 1600)
            let data = try converter.pcm(back)
            try a.push(data)
            ref.append(PCMConverter.encode(i >= 30 && i < 60 ? [Float](repeating: 0, count: 1600) : signal))
            try v.push(Signal.frame(i), us: Int64(i) * 1_000_000 / 30)
            return sqrt(back.reduce(0) { $0 + Double($1 * $1) } / 1600)
        }
        try a.finish()
        try v.finish()
        try j.close(id)
        precondition(asDropped(ring) == 0 && rms[2] > 0.1 && rms[37] == 0 && rms[60] > 0.1)
        let again = try Journal(dir)
        var n = 0
        for p in try again.parts(id) {
            let chunk = try again.data(id, p)
            if p.track == .audio {
                got.append(chunk.dropFirst(44))
                continue
            }
            let file = dir.appendingPathComponent("segment\(p.seq).mov")
            try chunk.write(to: file)
            let asset = AVURLAsset(url: file)
            let tracks = try await asset.loadTracks(withMediaType: .video)
            let reader = try AVAssetReader(asset: asset)
            let out = AVAssetReaderTrackOutput(
                track: tracks[0],
                outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
            reader.add(out)
            precondition(reader.startReading())
            while out.copyNextSampleBuffer() != nil { n += 1 }
            precondition(reader.status == .completed)
        }
        precondition(n == 120 && got == ref)
        let album = try await MediaExport.render(id, store: j)
        try checkStudio(
            album.tracks.first { $0.lane == .audio }?.atUs == 95123
                && album.tracks.first { $0.lane == .audio }?.durationUs == 4_000_000,
            "Tonversatz oder Laufzeit falsch.")
        try StudioPaths.checkCapacity(2_000_000_000)
        do {
            try StudioPaths.checkCapacity(1_999_999_999)
            throw StudioError("Speichergrenze wurde ignoriert.")
        } catch let e as StudioError where e.description.contains("2 GB") {}
        let saved = try j.directory(again.take(id))
        let wave = saved.appendingPathComponent(album.tracks.first { $0.lane == .audio }!.file)
        try checkStudio(try Data(contentsOf: wave).dropFirst(44) == ref, "WAV-Montage falsch")
        let movie = saved.appendingPathComponent(album.tracks.first { $0.lane == .video }!.file)
        for (src, name) in [(wave, "Ton.wav"), (movie, "Bild.mov")] {
            let out = dir.appendingPathComponent(name)
            try await MediaExport.extract(src, from: 1, until: 2.5, to: out)
            let duration = try await AVURLAsset(url: out).load(.duration).seconds
            try checkStudio(abs(duration - 1.5) < 0.05, "Schnittdauer falsch")
        }
        let clip = try Data(contentsOf: dir.appendingPathComponent("Ton.wav"))
        try checkStudio(clip.dropFirst(44) == ref[96000..<240000], "Samples im Schnitt weichen ab.")
        // The user can work on an export in Finder. Never return an altered export as if
        // it were the source recording, and never overwrite their edit.
        let edited = Data("Meine Fassung".utf8)
        try edited.write(to: wave, options: .atomic)
        let repaired = try await MediaExport.render(id, store: j)
        let rebuilt = saved.appendingPathComponent(repaired.tracks.first { $0.lane == .audio }!.file)
        guard rebuilt != wave, try Data(contentsOf: wave) == edited,
            try Data(contentsOf: rebuilt).dropFirst(44) == ref
        else {
            print("FAIL Ein manuell geänderter Export wurde mit dem Original verwechselt oder ersetzt.")
            exit(1)
        }
        let third = try await MediaExport.render(id, store: again)
        try checkStudio(third.tracks == repaired.tracks, "Identische Spuren wurden doppelt geschrieben.")
        print("PASS Bearbeitete Kopie erhalten, Original erneut erstellt, keine Duplikate.")
        let partial = UUID().uuidString
        try j.start(r, id: partial, title: "Unterbrochen", start: clockMS())
        try j.append(partial, member: r.member, lane: .audio, at: 0, duration: 1, format: "wav", data: ref)
        try again.repair()
        let t = try again.take(partial)
        precondition(t.interrupted && t.total == 1)
        let prior = Studio(
            id: UUID().uuidString, title: "Einladung", member: UUID().uuidString, name: "Jo", role: "guest",
            origin: "https://studio.invalid")
        let successor = Studio(
            id: prior.id, title: prior.title, member: UUID().uuidString, name: prior.name, role: "guest",
            origin: prior.origin)
        try j.register(prior)
        let unconfirmed = UUID().uuidString
        try j.start(prior, id: unconfirmed, title: "Teilaufnahme", start: 0)
        try j.append(unconfirmed, member: prior.member, lane: .audio, at: 0, duration: 1, format: "wav", data: ref)
        try again.repair()
        do {
            try again.renewGuest(prior, with: successor)
            preconditionFailure("Zugangswechsel bei offener Übertragung")
        } catch let e as StudioError {
            precondition(e.description.contains("unbestätigte Spuren"))
        }
        let stored = try j.room(prior.id)
        let heldParts = try j.parts(unconfirmed)
        precondition(stored == prior && heldParts.first?.member == prior.member && heldParts.count == 1)
        let original = try j.data(unconfirmed, heldParts[0])
        precondition(original == ref)
        print("PASS Keine Übergabe offener Aufnahmen an einen neuen Zugang.")
        let muted = Signal.pcm(0, length: 10)
        _ = asPush(ring, muted, 10, 192003)
        precondition(asDropped(ring) == 3)
        print(
            "PASS 192000 Samples exakt, 48000 stumm, 120 dekodierte Bilder, Lückenerkennung, SQLite-Wiederöffnung und Reparatur."
        )
    }
}
