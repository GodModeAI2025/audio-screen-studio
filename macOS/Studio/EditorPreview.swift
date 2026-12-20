import AVFoundation
import SwiftUI

struct EditorStem: Hashable, Sendable {
    let name: String, url: URL, delay: Double
    // Each bar represents the peak of one time interval of this file.
    func envelope(duration: Double) async throws -> [Float] {
        let asset = AVURLAsset(url: url)
        guard let track = try await asset.loadTracks(withMediaType: .audio).first else { return [] }
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000,
            AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true,
            AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
        ]
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: settings)
        guard reader.canAdd(output) else { return [] }
        reader.add(output)
        guard reader.startReading() else { return [] }
        var levels = [Float](repeating: 0, count: 540)
        while let sample = output.copyNextSampleBuffer() {
            try Task.checkCancellation()
            guard let block = sample.dataBuffer, sample.numSamples > 0,
                CMBlockBufferGetDataLength(block) == sample.numSamples * 4
            else { continue }
            var data = [Float](repeating: 0, count: sample.numSamples)
            let result = data.withUnsafeMutableBytes {
                CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: $0.count, destination: $0.baseAddress!)
            }
            guard result == kCMBlockBufferNoErr else { return [] }
            let start = sample.presentationTimeStamp.seconds + delay
            guard start.isFinite else { continue }
            let scale = Double(levels.count) / duration
            for i in data.indices {
                let loc = (start + Double(i) / 16000) * scale
                if loc >= 0 && loc < Double(levels.count) {
                    let k = Int(loc)
                    levels[k] = max(levels[k], min(abs(data[i]), 1))
                }
            }
        }
        return reader.status == .completed ? levels : []
    }
}

struct SoundPreview: View {
    let player: AVPlayer
    let duration: Double
    let stems: [EditorStem]
    let volumes: [String: Double]
    @State private var traces = [[Float]]()
    static var colors: [Color] {
        [
            Color(red: 0.35, green: 0.91, blue: 0.80), Color(red: 0.69, green: 0.62, blue: 1),
            Color(red: 1, green: 0.65, blue: 0.51), Color.cyan,
        ]
    }
    func time(_ seconds: Double) -> String {
        let s = max(0, Int((seconds * 10).rounded()))
        return String(format: "%02d:%02d,%d", s / 600, (s / 10) % 60, s % 10)
    }
    func seek(_ seconds: Double) {
        player.currentItem?.forwardPlaybackEndTime = .invalid
        player.seek(
            to: VoiceFile.position(seconds), toleranceBefore: .zero, toleranceAfter: .zero)
    }
    func toggle() {
        if player.rate > 0 {
            player.pause()
            return
        }
        if player.currentTime().seconds >= duration - 0.01 { seek(0) }
        player.currentItem?.forwardPlaybackEndTime = .invalid
        player.play()
    }
    var body: some View {
        TimelineView(.periodic(from: Date(), by: 0.15)) { _ in
            let current = player.currentTime().seconds
            let position = current.isFinite ? min(duration, max(0, current)) : 0
            let playing = player.rate > 0
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Label(stems.count > 1 ? "Stimmen im Mix" : "Tonspur", systemImage: "waveform").font(.headline)
                    Spacer()
                    Text(time(position) + "  /  " + time(duration)).monospacedDigit()
                }
                ZStack {
                    if !traces.contains(where: { !$0.isEmpty }) {
                        if traces.isEmpty {
                            ProgressView().controlSize(.small)
                        } else {
                            Text("Wellenform nicht verfügbar").foregroundStyle(.secondary)
                        }
                    }
                    Canvas { ctx, size in
                        let step = size.height / CGFloat(max(1, stems.count))
                        for (row, values) in traces.enumerated() where !values.isEmpty && row < stems.count {
                            let mid = step * (CGFloat(row) + 0.5)
                            let volume = volumes[stems[row].name] ?? 1
                            let width = size.width / CGFloat(values.count)
                            var path = Path()
                            for (i, p) in values.enumerated() {
                                let base = CGFloat(i) * width
                                let h = max(0.7, sqrt(CGFloat(p) * volume) * (step * 0.44))
                                path.move(to: .init(x: base, y: mid - h))
                                path.addLine(to: .init(x: base, y: mid + h))
                            }
                            ctx.stroke(
                                path,
                                with: .color(Self.colors[row % Self.colors.count].opacity(volume > 0 ? 1 : 0.4)),
                                lineWidth: max(1, width))
                        }
                        let x = size.width * position / duration
                        ctx.fill(
                            Path(.init(x: 0, y: 0, width: x, height: size.height)),
                            with: .color(.white.opacity(0.07)))
                        ctx.fill(Path(.init(x: x, y: 0, width: 1.75, height: size.height)), with: .color(.white))
                    }.accessibilityHidden(true)
                }
                HStack {
                    Button(action: toggle) {
                        Image(systemName: playing ? "pause.fill" : "play.fill").frame(width: 30, height: 30)
                    }.buttonStyle(.borderedProminent).buttonBorderShape(.circle).tint(.indigo)
                        .accessibilityLabel(playing ? "Pause" : "Abspielen").help(playing ? "Pause" : "Abspielen")
                    Slider(value: Binding(get: { position }, set: seek), in: 0...duration)
                        .accessibilityLabel("Wiedergabeposition").accessibilityValue(time(position))
                        .tint(Self.colors[0])
                }
            }
        }.foregroundStyle(.white).padding(18).background(Color(red: 0.076, green: 0.092, blue: 0.17))
            .task(id: stems) {
                traces = []
                for stem in stems {
                    let points = (try? await stem.envelope(duration: duration)) ?? []
                    if Task.isCancelled { return }
                    traces.append(points)
                }
            }
    }
}
