import AVFoundation
import Foundation

// Decode at the ORIGINAL rate. AVAssetReaderAudioMixOutput can lose the
// converter's tail for 44.1 kHz material on an edit boundary. Feed a continuous
// converter per voice and explicitly flush it with .endOfStream. Only a fixed
// number of frames per speaker is held, even for an hour-long interview.
struct VoiceFile: @unchecked Sendable {
    let source: AVURLAsset
    let track: AVAssetTrack
    let range: CMTimeRange
    let name: String
    let startFrame: Int64
    let frameCount: Int64
    static let rate = 48000
    // CMTime(seconds:preferredTimescale:) truncates sub-frame positions.
    // Preview and export share the nearest 48 kHz sample boundary.
    static func position(_ seconds: Double) -> CMTime {
        guard let frame = Int64(exactly: (seconds * Double(rate)).rounded()) else { return .invalid }
        return CMTime(value: frame, timescale: Int32(rate))
    }
    static func aligned(_ time: CMTime) -> CMTime {
        CMTimeConvertScale(time, timescale: Int32(rate), method: .roundHalfAwayFromZero)
    }
    static func frames(_ time: CMTime) -> Int64 {
        aligned(time).value
    }
    var endFrame: Int64 { startFrame + frameCount }
}

private final class VoiceStream {
    private let reader: AVAssetReader?
    private let output: AVAssetReaderTrackOutput?
    private let audioFile: AVAudioFile?
    private let decoded: AVAudioPCMBuffer?
    private var remaining: Int64 = 0
    private let converter: AVAudioConverter?
    private let input: AVAudioFormat
    private let target: AVAudioPCMBuffer
    private var samples: [Float] = []
    private var index = 0
    private var failure: Error?
    private let voice: VoiceFile
    private var cursor: Int64
    let level: Float

    init(_ voice: VoiceFile, from: Int64, level: Float) async throws {
        self.voice = voice
        self.level = level
        guard let format = try await voice.track.load(.formatDescriptions).first,
            let sourceRate = CMAudioFormatDescriptionGetStreamBasicDescription(format)?.pointee.mSampleRate,
            (8000...384000).contains(sourceRate),
            let mono = AVAudioFormat(standardFormatWithSampleRate: sourceRate, channels: 1),
            let pcm = AVAudioFormat(standardFormatWithSampleRate: Double(VoiceFile.rate), channels: 1),
            let buffer = AVAudioPCMBuffer(pcmFormat: pcm, frameCapacity: 8192)
        else { throw StudioError("Die Abtastrate dieser Stimme wird nicht unterstützt.") }
        input = mono
        target = buffer
        if sourceRate == pcm.sampleRate {
            converter = nil
        } else {
            guard let c = AVAudioConverter(from: mono, to: pcm) else {
                throw StudioError("Die Abtastrate lässt sich nicht anpassen.")
            }
            c.sampleRateConverterQuality = AVAudioQuality.max.rawValue
            converter = c
        }
        // For fragmented MP4 use the same decoder that supplied the frame
        // count in PodcastMix. An AVAssetReader track output can otherwise
        // finish a whole AAC packet early on successive reads of one file.
        // Read forward from the beginning so a late edit has the same priming
        // and resampler phase as an export of the entire episode.
        if ["m4a", "mp4", "aac"].contains(voice.source.url.pathExtension.lowercased()),
            let file = try? AVAudioFile(
                forReading: voice.source.url, commonFormat: .pcmFormatFloat32, interleaved: false),
            file.length > 0, file.processingFormat.sampleRate == sourceRate,
            (1...8).contains(file.processingFormat.channelCount),
            let decoded = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 8192)
        {
            audioFile = file
            self.decoded = decoded
            remaining = file.length
            cursor = voice.startFrame
            reader = nil
            output = nil
            return
        }
        audioFile = nil
        decoded = nil
        let settings: [String: Any] = [
            AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: sourceRate,
            AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true,
            AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
        ]
        let reader = try AVAssetReader(asset: voice.source)
        let output = AVAssetReaderTrackOutput(track: voice.track, outputSettings: settings)
        self.reader = reader
        self.output = output
        try checkStudio(reader.canAdd(output), "Die Tonspur lässt sich nicht abmischen.")
        reader.add(output)
        // Give the filter a full second of pre-roll when cutting into a voice.
        // For fragmented browser AAC, packet timestamps may drift from
        // decoded sample counts. An approximate seek can move a cut.
        let skip =
            voice.source.url.pathExtension.lowercased() == "wav"
            ? max(0, (from - voice.startFrame) / Int64(VoiceFile.rate) - 1) : 0
        cursor = voice.startFrame + skip * Int64(VoiceFile.rate)
        let first = CMTimeAdd(voice.range.start, CMTime(value: skip, timescale: 1))
        if skip > 0 { reader.timeRange = CMTimeRange(start: first, end: voice.range.end) }
        try checkStudio(
            reader.startReading(), reader.error?.localizedDescription ?? "Die Tonspur konnte nicht geöffnet werden."
        )
    }

    private func next(_ requested: Int) throws -> AVAudioPCMBuffer? {
        if let file = audioFile, let decoded {
            if remaining == 0 { return nil }
            let n = AVAudioFrameCount(min(remaining, Int64(min(requested, Int(decoded.frameCapacity)))))
            try file.read(into: decoded, frameCount: n)
            guard decoded.frameLength > 0, let channels = decoded.floatChannelData,
                let pcm = AVAudioPCMBuffer(pcmFormat: input, frameCapacity: decoded.frameLength),
                let mono = pcm.floatChannelData?[0]
            else { throw StudioError("Die Gastspur konnte nicht vollständig gelesen werden.") }
            let count = Int(file.processingFormat.channelCount)
            // Match the equal-power stereo fold-down used by the AVFoundation
            // preview. A simple mean attenuates a two-channel guest by 3 dB.
            let weight: Float = count == 2 ? 1 / Float(2).squareRoot() : 1 / Float(count)
            pcm.frameLength = decoded.frameLength
            for i in 0..<Int(decoded.frameLength) {
                var value: Float = 0
                for c in 0..<count { value += channels[c][i] }
                mono[i] = value * weight
            }
            remaining -= Int64(decoded.frameLength)
            return pcm
        }
        guard let output, let reader else { throw StudioError("Die Tonquelle fehlt.") }
        if index == samples.count {
            guard let buffer = output.copyNextSampleBuffer() else {
                try checkStudio(
                    reader.status == .completed, reader.error?.localizedDescription ?? "Unvollständige Tonspur.")
                return nil
            }
            guard let block = buffer.dataBuffer else { throw StudioError("Fehlender Audioblock.") }
            let length = CMBlockBufferGetDataLength(block)
            try checkStudio(
                length > 0 && length == buffer.numSamples * MemoryLayout<Float>.size, "Ungültiges Tonformat.")
            samples = [Float](repeating: 0, count: buffer.numSamples)
            let result = samples.withUnsafeMutableBytes {
                CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: length, destination: $0.baseAddress!)
            }
            try checkStudio(result == kCMBlockBufferNoErr, "Der Audioblock konnte nicht kopiert werden.")
            index = 0
        }
        let n = min(requested, samples.count - index)
        guard n > 0, let pcm = AVAudioPCMBuffer(pcmFormat: input, frameCapacity: AVAudioFrameCount(n))
        else { throw StudioError("Audiopuffer nicht verfügbar.") }
        pcm.frameLength = AVAudioFrameCount(n)
        samples.withUnsafeBufferPointer { pcm.floatChannelData![0].update(from: $0.baseAddress! + index, count: n) }
        index += n
        return pcm
    }

    private func pull(_ n: Int) throws -> AVAudioPCMBuffer? {
        guard let converter else { return try next(n) }
        target.frameLength = 0
        var issue: NSError?
        let state = converter.convert(to: target, error: &issue) { [self] requested, status in
            do {
                if failure == nil, let pcm = try next(Int(requested)) {
                    status.pointee = .haveData
                    return pcm
                }
            } catch { failure = error }
            status.pointee = .endOfStream
            return nil
        }
        if let failure { throw failure }
        if let issue { throw issue }
        try checkStudio(state != .error, "Fehler beim Anpassen der Abtastrate.")
        return target.frameLength > 0 ? target : nil
    }

    private var pending: AVAudioPCMBuffer?
    private var position = 0
    func add(to block: inout [Float], at base: Int64) throws {
        let end = min(voice.endFrame, base + Int64(block.count))
        while cursor < end {
            try Task.checkCancellation()
            if pending == nil {
                pending = try pull(8192)
                position = 0
            }
            guard let pending, let channel = pending.floatChannelData?[0] else {
                throw StudioError(
                    "Die Spur \(voice.source.url.lastPathComponent) endet früher als erwartet. Das Original bleibt erhalten."
                )
            }
            let n = min(Int(pending.frameLength) - position, Int(end - cursor))
            let first = max(0, Int(base - cursor))
            if first < n {
                let offset = Int(cursor - base)
                for i in first..<n { block[offset + i] += channel[position + i] * level }
            }
            cursor += Int64(n)
            position += n
            if position == Int(pending.frameLength) { self.pending = nil }
        }
    }
}

enum VoiceRender {
    static func write(_ sources: [VoiceFile], from: Int64, until: Int64, levels: [String: Float], url: URL)
        async throws
    {
        let header = try Wave.header(bytes: Int(until - from) * 2, rate: VoiceFile.rate)
        var streams = [VoiceStream]()
        for source in sources where from < source.endFrame && until > source.startFrame {
            let level = levels[source.name] ?? 0
            if level > 0 { streams.append(try await VoiceStream(source, from: from, level: level)) }
        }
        try checkStudio(!streams.isEmpty, "In diesem Ausschnitt ist keine Stimme ausgewählt.")
        try header.write(to: url, options: .withoutOverwriting)
        let sink = try FileHandle(forWritingTo: url)
        defer { try? sink.close() }
        try sink.seekToEnd()
        var cursor = from
        while cursor < until {
            try Task.checkCancellation()
            var block = [Float](repeating: 0, count: Int(min(8192, until - cursor)))
            for stream in streams { try stream.add(to: &block, at: cursor) }
            try sink.write(contentsOf: PCMConverter.encode(block))
            cursor += Int64(block.count)
        }
        try sink.synchronize()
    }
}
