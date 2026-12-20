import AVFoundation
import Foundation

// Inspect a downloaded browser screen track with the same decoder as the Mac
// editor. ffprobe can count frames even when QuickTime stops on the first resize.
@main struct ResizeProbe {
    static func main() async {
        do { try await run() } catch {
            print("FAIL \(error.localizedDescription)")
            exit(1)
        }
    }

    static func run() async throws {
        let asset = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
        guard try await asset.load(.isPlayable), let video = try await asset.loadTracks(withMediaType: .video).first
        else { throw Failure("Keine am Mac lesbare Bildschirmspur.") }
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(
            track: video, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
        output.alwaysCopiesSampleData = false
        reader.add(output)
        guard reader.startReading() else { throw Failure("Bildspur lässt sich nicht öffnen.") }
        var phases = [0, 0, 0]
        var last = 0
        while let sample = output.copyNextSampleBuffer() {
            guard let image = CMSampleBufferGetImageBuffer(sample),
                CVPixelBufferGetWidth(image) == 640 && CVPixelBufferGetHeight(image) == 360
            else { throw Failure("Das Aufnahmeformat hat sich geändert.") }
            CVPixelBufferLockBaseAddress(image, .readOnly)
            defer { CVPixelBufferUnlockBaseAddress(image, .readOnly) }
            let point = CVPixelBufferGetBaseAddress(image)!.assumingMemoryBound(to: UInt8.self)
                .advanced(by: CVPixelBufferGetBytesPerRow(image) * 295 + 4 * 320)
            let (blue, green, red) = (Int(point[0]), Int(point[1]), Int(point[2]))
            let phase: Int
            if red - green > 70 {
                phase = 1
            } else if green - red > 70 {
                phase = 2
            } else if blue - red > 40 {
                phase = 0
            } else {
                continue
            }
            guard last <= phase else { throw Failure("Falsche Reihenfolge der Bilder.") }
            phases[phase] += 1
            last = phase
        }
        guard reader.status == .completed, phases.allSatisfy({ $0 > 4 }) else {
            throw Failure("AVFoundation unterbrochen oder Bildinhalt fehlt. Phasen \(phases).")
        }
        print("PASS Bildschirm über Hoch- und Querformat hinweg bis zum Ende dekodiert · \(phases) Bilder.")
    }

    struct Failure: LocalizedError {
        var errorDescription: String?
        init(_ text: String) { errorDescription = text }
    }
}
