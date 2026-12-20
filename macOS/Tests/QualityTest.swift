import AVFoundation
import Foundation

// Signal.frame embeds the frame number as twelve black/white bars. Decode
// the rendered file to catch repeats, loss, reordering and wrong resolutions.
@main struct QualityTest {
    static func verify(_ file: URL, width: Int, height: Int, first: Int, count: Int, rate: Int) async throws {
        let movie = AVURLAsset(url: file)
        guard let source = try await movie.loadTracks(withMediaType: .video).first else {
            throw StudioError("Kein Video.")
        }
        let reader = try AVAssetReader(asset: movie)
        let output = AVAssetReaderTrackOutput(
            track: source, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
        output.alwaysCopiesSampleData = false
        reader.add(output)
        try checkStudio(reader.startReading(), "Kann die exportierte Spur nicht lesen.")
        var next = 0
        while let sample = output.copyNextSampleBuffer() {
            try autoreleasepool {
                guard let image = CMSampleBufferGetImageBuffer(sample) else { throw StudioError("Leeres Bild.") }
                let clock = sample.presentationTimeStamp.seconds
                try checkStudio(abs(clock - Double(next) / Double(rate)) < 0.003, "Zeitversatz in Bild \(next).")
                try checkStudio(
                    CVPixelBufferGetWidth(image) == width && CVPixelBufferGetHeight(image) == height,
                    "Unerwartete Größe.")
                CVPixelBufferLockBaseAddress(image, .readOnly)
                defer { CVPixelBufferUnlockBaseAddress(image, .readOnly) }
                let row = CVPixelBufferGetBaseAddress(image)!.advanced(
                    by: height / 10 * CVPixelBufferGetBytesPerRow(image)
                ).assumingMemoryBound(to: UInt8.self)
                var label = 0
                for bit in 0..<12 {
                    let x = (bit * width / 12 + width / 32) * 4
                    if min(row[x], row[x + 1], row[x + 2]) > 200 { label |= 1 << bit }
                }
                try checkStudio(
                    label == first + next, "Bild \(label) statt \(first+next) bei \(width) × \(height).")
                next += 1
            }
        }
        try checkStudio(reader.status == .completed && next == count, "Nur \(next) von \(count) Bildern lesbar.")
    }
    static func main() async throws {
        let root = URL(fileURLWithPath: CommandLine.arguments[1])
        let store = try Journal(root)
        let room = Studio.local(title: "Bildprobe", name: "Lin")
        try store.register(room)
        for width in [1280, 1920, 3840] {
            let height = width * 9 / 16
            let id = UUID().uuidString.lowercased()
            try store.start(room, id: id, title: "Qualität \(height)p", start: clockMS())
            let video = VideoWriter(journal: store, take: id, member: room.member, lane: .video)
            let screen = VideoWriter(journal: store, take: id, member: room.member, lane: .screen)
            let audio = AudioWriter(journal: store, take: id, member: room.member, rate: 48000)
            let started = ticksUs()
            for i in 0..<78 {
                let target = Int64(i) * 1_000_000 / 30
                let wait = target - (ticksUs() - started)
                if wait > 0 { try await Task.sleep(for: .microseconds(wait)) }
                try autoreleasepool {
                    try video.push(Signal.frame(i, width: width, height: height), us: target)
                    if i % 2 == 0 {
                        try screen.push(Signal.frame(i / 2 + 512, width: 1920, height: 1080), us: target)
                    }
                    try audio.push(PCMConverter.encode(Signal.pcm(1600 * i, length: 1600)))
                }
            }
            try audio.finish()
            try video.finish()
            try screen.finish()
            try store.close(id)
            let elapsed = ticksUs() - started
            let reopened = try Journal(root)
            let parts = try reopened.parts(id)
            let maximum = parts.map(\.size).max() ?? 0
            try checkStudio(
                parts.count == 7 && maximum <= 16 * 1024 * 1024,
                "Anzahl oder Größe der Segmente außerhalb der Grenzen.")
            let album = try await MediaExport.render(id, store: reopened)
            try checkStudio(album.tracks.count == 3, "Spur fehlt.")
            let folder = try reopened.directory(reopened.take(id))
            for track in album.tracks {
                let path = folder.appendingPathComponent(track.file)
                switch track.lane {
                case .video: try await verify(path, width: width, height: height, first: 0, count: 78, rate: 30)
                case .screen: try await verify(path, width: 1920, height: 1080, first: 512, count: 39, rate: 15)
                case .audio:
                    let bytes = try Data(contentsOf: path)
                    try checkStudio(
                        bytes.dropFirst(44) == PCMConverter.encode(Signal.pcm(0, length: 78 * 1600)),
                        "Ton weicht ab.")
                case .asset: throw StudioError("Zusätzliche Datei.")
                }
            }
            print(
                "PASS \(width) × \(height) · 78 Kamerabilder, 39 Bildschirmbilder in 1080p und 124800 Samples. Größter Abschnitt \(maximum) Bytes. Schreiben einschließlich Abschluss \(elapsed/1000) ms."
            )
        }
    }
}
