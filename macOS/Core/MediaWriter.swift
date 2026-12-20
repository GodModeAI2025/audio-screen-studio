import AVFoundation
import Foundation

enum Wave {
    static func header(bytes: Int, rate: Int) throws -> Data {
        try checkStudio(
            bytes >= 0 && bytes <= Int(UInt32.max) - 36 && (8000...384000).contains(rate),
            "Die WAV-Grenze ist erreicht. Die Einzelabschnitte bleiben erhalten.")
        var out = Data()
        func ascii(_ s: String) { out.append(contentsOf: s.utf8) }
        func n32(_ n: Int) { withUnsafeBytes(of: UInt32(n).littleEndian) { out.append(contentsOf: $0) } }
        func n16(_ n: Int) { withUnsafeBytes(of: UInt16(n).littleEndian) { out.append(contentsOf: $0) } }
        ascii("RIFF")
        n32(bytes + 36)
        ascii("WAVEfmt ")
        n32(16)
        n16(1)
        n16(1)
        n32(rate)
        n32(rate * 2)
        n16(2)
        n16(16)
        ascii("data")
        n32(bytes)
        return out
    }
    static func rate(_ data: Data) throws -> Int {
        try checkStudio(data.count >= 44, "WAV-Kopf fehlt.")
        let hz = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 24, as: UInt32.self) }.littleEndian)
        try checkStudio(
            data.prefix(44) == (try header(bytes: data.count - 44, rate: hz)), "Unerwartetes WAV-Format.")
        return hz
    }
}

// Input is one mono channel. A single converter carries its phase across tap buffers.
final class PCMConverter {
    private let input: AVAudioFormat
    private let output: AVAudioFormat
    private let converter: AVAudioConverter
    init(from: Double, to: Double) throws {
        guard let i = AVAudioFormat(standardFormatWithSampleRate: from, channels: 1),
            let o = AVAudioFormat(standardFormatWithSampleRate: to, channels: 1),
            let c = AVAudioConverter(from: i, to: o)
        else { throw StudioError("Abtastrate wird nicht unterstützt.") }
        input = i
        output = o
        converter = c
        converter.sampleRateConverterQuality = AVAudioQuality.high.rawValue
    }
    func pcm(_ mono: [Float]) throws -> Data {
        guard !mono.isEmpty else { return Data() }
        if input.sampleRate == output.sampleRate { return Self.encode(mono) }
        guard let target = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: 4096)
        else { throw StudioError("Zu wenig Speicher für die Tonspur.") }
        var position = 0
        var data = Data()
        while true {
            var issue: NSError?
            target.frameLength = 0
            let status = converter.convert(to: target, error: &issue) { [input] requested, flag in
                let count = min(mono.count - position, Int(requested))
                guard count > 0 else {
                    flag.pointee = .noDataNow
                    return nil
                }
                guard let part = AVAudioPCMBuffer(pcmFormat: input, frameCapacity: AVAudioFrameCount(count)) else {
                    flag.pointee = .noDataNow
                    return nil
                }
                part.frameLength = AVAudioFrameCount(count)
                mono.withUnsafeBufferPointer {
                    part.floatChannelData![0].update(from: $0.baseAddress! + position, count: count)
                }
                position += count
                flag.pointee = .haveData
                return part
            }
            if let issue { throw issue }
            try checkStudio(status != .error, "Abtastrate konnte nicht gewandelt werden.")
            data.append(
                Self.encode(UnsafeBufferPointer(start: target.floatChannelData![0], count: Int(target.frameLength)))
            )
            if status == .inputRanDry || target.frameLength == 0 { break }
        }
        try checkStudio(position == mono.count, "Eingabepuffer nicht vollständig gelesen.")
        return data
    }
    func finish() throws -> Data {
        guard input.sampleRate != output.sampleRate else { return Data() }
        defer { converter.reset() }
        guard let target = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: 8192) else {
            throw StudioError("Kein Speicher zum Abschließen der Tonspur.")
        }
        var data = Data()
        while true {
            target.frameLength = 0
            var error: NSError?
            let state = converter.convert(to: target, error: &error) { _, flag in
                flag.pointee = .endOfStream
                return nil
            }
            if let error { throw error }
            try checkStudio(state != .error, "Die Tonspur konnte nicht abgeschlossen werden.")
            data.append(
                Self.encode(UnsafeBufferPointer(start: target.floatChannelData![0], count: Int(target.frameLength)))
            )
            if state == .endOfStream || target.frameLength == 0 { break }
        }
        return data
    }
    static func encode<C: Collection>(_ floats: C) -> Data where C.Element == Float {
        floats.map { s in Int16((min(1, max(-1, s.isFinite ? s : 0)) * 32767).rounded()).littleEndian }
            .withUnsafeBytes { Data($0) }
    }
}

final class AudioWriter {
    private let rate: Int, take: String, member: String, journal: Journal
    private var bytes = Data()
    private var frames: Int64 = 0
    private let offsetUs: Int64
    init(journal: Journal, take: String, member: String, rate: Int, offsetUs: Int64 = 0) {
        self.offsetUs = max(0, offsetUs)
        self.journal = journal
        self.rate = rate
        self.take = take
        self.member = member
    }
    func push(_ pcm: Data) throws {
        bytes.append(pcm)
        while bytes.count >= rate * 2 { try commit(rate * 2) }
    }
    func finish() throws {
        if !bytes.isEmpty { try commit(bytes.count) }
        try checkStudio(frames > 0, "Die Tonspur hat noch keine Samples.")
    }
    private func us(_ frame: Int64) -> Int64 { frame * 1_000_000 / Int64(rate) }
    private func commit(_ n: Int) throws {
        try StudioPaths.writable(journal.root)
        let end = frames + Int64(n / 2)
        var wav = try Wave.header(bytes: n, rate: rate)
        wav.append(bytes.prefix(n))
        try journal.append(
            take, member: member, lane: .audio, at: offsetUs + us(frames), duration: us(end) - us(frames),
            format: "wav", data: wav)
        frames = end
        bytes.removeFirst(n)
    }
}

private final class MovieSegment {
    let url: URL, writer: AVAssetWriter, input: AVAssetWriterInput, adaptor: AVAssetWriterInputPixelBufferAdaptor
    let at: Int64, width: Int, height: Int
    var last: Int64 = -1
    var step: Int64 = 33_333
    init(_ frame: CVPixelBuffer, at: Int64, dir: URL) throws {
        url = dir.appendingPathComponent(UUID().uuidString + ".mov")
        width = CVPixelBufferGetWidth(frame)
        height = CVPixelBufferGetHeight(frame)
        self.at = at
        writer = try AVAssetWriter(outputURL: url, fileType: .mov)
        input = AVAssetWriterInput(
            mediaType: .video,
            outputSettings: [
                AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
                AVVideoCompressionPropertiesKey: [
                    AVVideoAverageBitRateKey: min(24_000_000, max(1_500_000, width * height * 5)),
                    AVVideoMaxKeyFrameIntervalKey: 30, AVVideoAllowFrameReorderingKey: false,
                ],
            ])
        input.expectsMediaDataInRealTime = true
        adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
        try checkStudio(writer.canAdd(input), "Videoformat konnte nicht vorbereitet werden.")
        writer.add(input)
        guard writer.startWriting() else {
            throw writer.error ?? StudioError("Videospur kann nicht gespeichert werden.")
        }
        writer.startSession(atSourceTime: .zero)
    }
    func append(_ buffer: CVPixelBuffer, us: Int64) throws {
        let t = max(last + 1, us - at)
        // This is a private encoding queue, never the input callback or the main thread.
        let limit = DispatchTime.now().uptimeNanoseconds + 300_000_000
        while !input.isReadyForMoreMediaData && writer.status == .writing
            && DispatchTime.now().uptimeNanoseconds < limit
        {
            Thread.sleep(forTimeInterval: 0.001)
        }
        guard input.isReadyForMoreMediaData,
            adaptor.append(buffer, withPresentationTime: CMTime(value: t, timescale: 1_000_000))
        else {
            throw writer.error ?? StudioError("Der Videoencoder kommt nicht nach. Qualität reduzieren.")
        }
        if last >= 0 { step = max(1, min(250_000, t - last)) }
        last = t
    }
    func complete(nextTime: Int64?) throws -> (Data, Int64) {
        defer { try? FileManager.default.removeItem(at: url) }
        let end = max(last + 1, nextTime.map { $0 - at } ?? (last + step))
        writer.endSession(atSourceTime: CMTime(value: end, timescale: 1_000_000))
        input.markAsFinished()
        let sem = DispatchSemaphore(value: 0)
        writer.finishWriting { sem.signal() }
        guard sem.wait(timeout: .now() + 20) == .success, writer.status == .completed else {
            throw writer.error ?? StudioError("Videoabschnitt konnte nicht gesichert werden.")
        }
        return (try Data(contentsOf: url), end)
    }
}

// Each fragment is independently decodable, so a crash cannot invalidate prior video.
final class VideoWriter {
    private let take: String, member: String, lane: Lane, journal: Journal
    private var segment: MovieSegment?
    init(journal: Journal, take: String, member: String, lane: Lane) {
        self.journal = journal
        self.take = take
        self.member = member
        self.lane = lane
    }
    func push(_ frame: CVPixelBuffer, us: Int64) throws {
        if let s = segment,
            us - s.at >= 2_000_000 || s.width != CVPixelBufferGetWidth(frame)
                || s.height != CVPixelBufferGetHeight(frame)
        {
            try finish(nextTime: us)
        }
        if segment == nil {
            try StudioPaths.writable(journal.root)
            segment = try MovieSegment(frame, at: us, dir: journal.root)
        }
        try segment?.append(frame, us: us)
    }
    func finish(nextTime: Int64? = nil) throws {
        if let s = segment {
            segment = nil
            let (data, duration) = try s.complete(nextTime: nextTime)
            try journal.append(
                take, member: member, lane: lane, at: s.at, duration: duration, format: "mov", data: data)
        }
    }
}
