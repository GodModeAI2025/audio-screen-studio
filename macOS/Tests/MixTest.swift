import AVFoundation
import Foundation

@main struct MixTest {
    static func main() async {
        do { try await run() } catch {
            print("FAIL \(error.localizedDescription)")
            exit(1)
        }
    }
    static func run() async throws {
        let folder = URL(fileURLWithPath: CommandLine.arguments[1])
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        func voice(_ name: String, _ rate: Int, _ frequency: Double, _ delay: Int64) throws -> TrackFile {
            let file = name + ".wav"
            let data = PCMConverter.encode(Signal.pcm(0, length: rate * 3, hz: frequency, rate: Double(rate)))
            let bytes = try Wave.header(bytes: data.count, rate: rate) + data
            try bytes.write(to: folder.appendingPathComponent(file))
            return TrackFile(member: name, name: name, lane: .audio, file: file, atUs: delay, durationUs: 3_000_000)
        }
        let a = try voice("Studio", 48000, 440, 38_000)
        let b = try voice("Gast", 44100, 730, 538_000)
        let mix = try await PodcastMix.prepare([a, b], folder: folder)
        try checkStudio(abs(mix.duration - 3.5) < 0.0001, "Laufzeit der Mischung falsch.")
        func amplitude(_ data: Data, at: Double, hz: Double) -> Double {
            let length = 4800
            return data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) -> Double in
                var x = 0.0
                var y = 0.0
                for n in 0..<length {
                    let value =
                        Double(bytes.loadUnaligned(fromByteOffset: 44 + (Int(at * 48000) + n) * 2, as: Int16.self))
                        / 32768
                    let angle = 2 * Double.pi * hz * Double(n) / 48000
                    x += value * sin(angle)
                    y += value * cos(angle)
                }
                return hypot(x, y) * 2 / Double(length)
            }
        }
        for (index, values) in [[String: Double](), [a.id: 0.25, b.id: 0.5], [a.id: 0, b.id: 1]].enumerated() {
            let out = folder.appendingPathComponent("Mix\(index).wav")
            try await mix.export(from: 0.1, until: 3.4, volumes: values, to: out)
            let data = try Data(contentsOf: out)
            try checkStudio(
                try Wave.rate(data) == 48000 && data.count == 316844, "Anzahl der Samples im Mix falsch.")
            let s0 = (values[a.id] ?? 1) * 0.115
            let s1 = (values[b.id] ?? 1) * 0.115
            for (p, t0, t1) in [(0.1, s0, 0.0), (0.7, s0, s1), (3.1, 0.0, s1)] {
                let u = amplitude(data, at: p, hz: 440)
                let v = amplitude(data, at: p, hz: 730)
                try checkStudio(
                    abs(u - t0) < 0.008 && abs(v - t1) < 0.008,
                    "Falscher Pegel bei \(p) s. Erwartet \(t0) und \(t1), gemessen \(u) und \(v).")
            }
            print("PASS 158400 Samples bei 48 kHz, Versatz 500 ms, Lautstärke \(index+1) geprüft.")
        }
        let entire = folder.appendingPathComponent("Gesamt.wav")
        try await mix.export(from: 0, until: mix.duration, volumes: [:], to: entire)
        let full = try Data(contentsOf: entire)
        try checkStudio(
            full.count == 336044 && abs(amplitude(full, at: 3.4, hz: 730) - 0.115) < 0.008,
            "Das Ende der Gastspur fehlt.")
        let last = full.suffix(92).withUnsafeBytes { (ptr: UnsafeRawBufferPointer) -> Double in
            ptr.bindMemory(to: Int16.self).map { abs(Double($0)) }.reduce(0, +) / 46
        }
        try checkStudio(last > 1600, "Die letzten 46 Samples fehlen.")
        print("PASS Vollständige Folge mit 168000 Samples inklusive der letzten 46 Signalwerte.")
        let tail = folder.appendingPathComponent("Gast-Ende.wav")
        try await mix.export(from: 3.325, until: 3.5, volumes: [:], to: tail)
        let tailData = try Data(contentsOf: tail)
        try checkStudio(
            tailData.count == 16844 && tailData.suffix(16000) == full.suffix(16000),
            "Später Schnitt hat andere Abtastwerte.")
        print("PASS Spätschnitt und Ende des gesamten Exports sind abtastgenau identisch.")
        // 1.7 ms puts a voice 81.6 output frames after the first voice.
        // Match the nearest sample at both edges, including the final frame.
        let delayed = try voice("Versatz", 48000, 440, 39_700)
        let staggered = try await PodcastMix.prepare([a, delayed], folder: folder)
        let all = folder.appendingPathComponent("Versatz-Gesamt.wav")
        let solo = folder.appendingPathComponent("Versatz-Solo.wav")
        try await staggered.export(from: 0, until: staggered.duration, volumes: [a.id: 0], to: all)
        try await staggered.export(from: 0.0017, until: staggered.duration, volumes: [a.id: 0], to: solo)
        let allBytes = try Data(contentsOf: all)
        let soloBytes = try Data(contentsOf: solo)
        try checkStudio(
            allBytes.count == 44 + 144082 * 2 && soloBytes.count == 44 + 144000 * 2
                && allBytes.dropFirst(44).prefix(82 * 2).allSatisfy { $0 == 0 }
                && allBytes.dropFirst(44 + 82 * 2) == soloBytes.dropFirst(44)
                && allBytes.suffix(2) != Data([0, 0]),
            "Versetztes Signal abgeschnitten. \((allBytes.count - 44) / 2) statt 144082 Samples.")
        print("PASS 1,7 ms Startversatz · 82 leere und 144000 Nutzsamples bis zur Schnittkante.")
        if let source = ProcessInfo.processInfo.environment["STUDIO_MIX_FIXTURE"] {
            let directory = URL(fileURLWithPath: source)
            let album = try JSONDecoder().decode(
                Album.self, from: Data(contentsOf: directory.appendingPathComponent("Spuren.json")))
            let voices = album.tracks.filter { $0.lane == .audio }
            let mixed = try await PodcastMix.prepare(voices, folder: directory)
            let file = folder.appendingPathComponent("Sitzung.wav")
            try await mixed.export(from: 0, until: mixed.duration, volumes: [:], to: file)
            let real = try Data(contentsOf: file)
            try checkStudio(
                real.count == Int((mixed.duration * 48000).rounded()) * 2 + 44, "Falsche Sitzungslänge.")
            for p in [2.4, mixed.duration - 2] {
                let x = amplitude(real, at: p, hz: 440)
                let y = amplitude(real, at: p, hz: 510)
                print("Sitzung bei \(p) s · \(x), \(y)")
                try checkStudio(
                    abs(x - 0.115) < 0.012 && abs(y - 0.0495) < 0.012, "Stimme fehlt oder Pegel weicht ab.")
            }
            for voice in voices {
                let url = directory.appendingPathComponent(voice.file)
                let clip = folder.appendingPathComponent(voice.id + ".wav")
                let seconds = try await AVURLAsset(url: url).load(.duration).seconds
                try await MediaExport.extract(url, from: 0, until: seconds, to: clip)
                let original = try AVAudioFile(forReading: url)
                let part = try AVAudioFile(forReading: clip)
                try checkStudio(original.length == part.length, "Komplette Einzelspur verändert.")
                print("PASS Einzelspur \(url.pathExtension) · \(part.length) Samples.")
                if url.pathExtension.lowercased() == "m4a" {
                    // A fragmented browser recording used to lose an entire AAC
                    // packet on some (but not all) decodes of the same track.
                    let solo = try await PodcastMix.prepare([voice], folder: directory)
                    let expected = Int(
                        (Double(original.length) * 48000 / original.processingFormat.sampleRate).rounded())
                    var reference: [Int16]?
                    for pass in 0..<4 {
                        let output = folder.appendingPathComponent("AAC-\(pass).wav")
                        try await solo.export(from: 0, until: solo.duration, volumes: [:], to: output)
                        let data = try Data(contentsOf: output)
                        try checkStudio(data.count == 44 + 2 * expected, "AAC-Paket am Spurende fehlt.")
                        let window = data.suffix(min(expected, 72000) * 2).withUnsafeBytes {
                            Array($0.bindMemory(to: Int16.self))
                        }
                        if let reference {
                            try checkStudio(
                                zip(window, reference).allSatisfy { abs(Int($0) - Int($1)) <= 1 },
                                "Die wiederholte Gastmischung ist zeitlich verschoben.")
                        } else {
                            reference = window
                        }
                    }
                    print(
                        "PASS Vier vollständige AAC-Durchläufe mit je \(expected) Samples und identischem Zeitbezug."
                    )
                }
            }
            let last = folder.appendingPathComponent("Schluss.wav")
            try await mixed.export(from: mixed.duration - 1.5, until: mixed.duration, volumes: [:], to: last)
            let endData = try Data(contentsOf: last)
            // AAC decoding and float-to-PCM rounding can differ by one
            // quantization step. Do not tolerate a shifted or lost sample.
            func samples(_ d: Data) -> [Int16] {
                d.suffix(144000).withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }
            }
            let delta = zip(samples(real), samples(endData)).map { abs(Int($0) - Int($1)) }
            let quantized = delta.filter { $0 != 0 }.count
            try checkStudio(
                endData.count == 144044 && delta.count == 72000 && (delta.max() ?? 2) <= 1 && quantized < 720,
                "Schnitt am Ende der Gastaufnahme weicht ab.")
            print("PASS 72000 synchronisierte Werte, \(quantized) weichen um eine 16-Bit-Stufe ab.")
            for (i, picture) in album.tracks.filter({ $0.lane == .video || $0.lane == .screen }).enumerated() {
                let movie = try await PodcastMix.prepare(voices, picture: picture, folder: directory)
                let file = folder.appendingPathComponent("Film\(i).mov")
                try await movie.export(from: 0.65, until: 3.85, volumes: [:], to: file)
                let asset = AVURLAsset(url: file)
                let tracks = try await asset.load(.tracks)
                let duration = try await asset.load(.duration)
                try checkStudio(
                    tracks.contains { $0.mediaType == .video } && tracks.contains { $0.mediaType == .audio }
                        && abs(duration.seconds - 3.2) < 0.12, "Filmspur fehlt.")
                print("PASS \(picture.lane.label) und beide Stimmen · \(duration.seconds) s.")
            }
        }
        let silent = folder.appendingPathComponent("Leer.wav")
        do {
            try await mix.export(from: 0, until: 2, volumes: [a.id: 0, b.id: 0], to: silent)
            throw StudioError("Stummer Export ohne Rückmeldung.")
        } catch let e as StudioError where e.description.contains("Stimmen") {}
        try checkStudio(!FileManager.default.fileExists(atPath: silent.path), "Leere Datei übrig.")
    }
}
