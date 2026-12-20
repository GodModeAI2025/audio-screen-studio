import AVFoundation
import CoreImage
import Foundation

private final class ImageLane: @unchecked Sendable {
    let queue: DispatchQueue
    let lane: Lane
    let preview: @Sendable (Lane, Data) -> Void
    let problem: @Sendable (String) -> Void
    let context = CIContext(options: [.cacheIntermediates: false])
    let allowed = DispatchSemaphore(value: 10)
    var writer: VideoWriter?
    var previous: Int64 = 0, started: Int64 = 0
    var lastStill: CVPixelBuffer?
    private var idle: DispatchSourceTimer?
    private var lastWritten: Int64 = 0
    var failed = false
    init(
        _ lane: Lane, _ preview: @escaping @Sendable (Lane, Data) -> Void,
        _ problem: @escaping @Sendable (String) -> Void
    ) {
        self.lane = lane
        self.preview = preview
        self.problem = problem
        queue = DispatchQueue(label: "studio.write." + lane.rawValue, qos: .userInitiated)
    }
    func begin(_ store: Journal, _ room: Studio, _ id: String, _ epoch: Int64) {
        queue.sync {
            failed = false
            started = epoch
            writer = VideoWriter(journal: store, take: id, member: room.member, lane: lane)
            if lane == .screen {
                if let lastStill { write(lastStill, when: ticksUs()) }
                // ScreenCaptureKit may deliver no frames for a static slide.
                // Keep its presentation interval durable while sharing.
                let clock = DispatchSource.makeTimerSource(queue: queue)
                clock.schedule(deadline: .now() + 0.5, repeating: .milliseconds(500))
                clock.setEventHandler { [weak self] in
                    guard let self, let lastStill, ticksUs() - lastWritten >= 450_000 else { return }
                    write(lastStill, when: ticksUs())
                }
                idle = clock
                clock.resume()
            }
        }
    }
    private func write(_ pixels: CVPixelBuffer, when: Int64) {
        guard let writer, !failed, when >= started else { return }
        do {
            try writer.push(pixels, us: when - started)
            lastWritten = when
        } catch {
            failed = true
            problem(error.localizedDescription)
        }
    }
    func accept(_ pixels: CVPixelBuffer, _ when: Int64) {
        guard allowed.wait(timeout: .now()) == .success else {
            problem("Die Bildverarbeitung kommt nicht nach. Reduziere die Auflösung.")
            return
        }
        queue.async { [self] in
            defer { allowed.signal() }
            autoreleasepool {
                if lane == .screen { lastStill = pixels }
                write(pixels, when: when)
                if when - previous > 66_000 {
                    previous = when
                    let input = CIImage(cvPixelBuffer: pixels)
                    let scale = min(1, (lane == .screen ? 960 : 640) / input.extent.width)
                    let small = input.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
                    if let image = context.jpegRepresentation(
                        of: small, colorSpace: CGColorSpaceCreateDeviceRGB(),
                        options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.72])
                    {
                        preview(lane, image)
                    }
                }
            }
        }
    }
    func finish(_ stamp: Int64, stopShare: Bool = false) throws {
        try queue.sync {
            // End this segment, preserving the take and its timebase for a subsequent share.
            defer {
                if stopShare {
                    lastStill = nil
                } else {
                    idle?.cancel()
                    idle = nil
                    writer = nil
                }
            }
            if let writer, let lastStill, lane == .screen, stamp > started, !failed {
                try writer.push(lastStill, us: stamp - started)
            }
            try writer?.finish()
        }
    }
}

final class StudioEngine: @unchecked Sendable {
    struct Output: Sendable {
        let audio: @Sendable (Data, Int, Float) -> Void
        let image: @Sendable (Lane, Data) -> Void
        let error: @Sendable (String) -> Void
        let shareEnded: @Sendable (String) -> Void
    }
    let store: Journal
    let output: Output
    private let queue = DispatchQueue(label: "studio.sound", qos: .userInteractive)
    private let cameraLane: ImageLane, displayLane: ImageLane
    private var audio: Microphone?, camera: CameraInput?, screen: ScreenInput?
    private var tick: DispatchSourceTimer?, demo: DispatchSourceTimer?
    private var current: String?
    private var pcm: AudioWriter?
    private var converter: PCMConverter?
    private var liveBytes = Data()
    private var rate = 48000, started: Int64 = 0, lastInput: Int64 = 0
    private var muted = false, broken = false, preview = false
    private var lastDrops: UInt64 = 0
    private var expectVideo = false
    private var isTesting = false
    init(store: Journal, output: Output) {
        self.store = store
        self.output = output
        cameraLane = ImageLane(.video, output.image, output.error)
        displayLane = ImageLane(.screen, output.image, output.error)
    }
    func prepare(_ preset: Preset) async throws {
        try await Devices.authorize(.audio)
        if preset.hasVideo { try await Devices.authorize(.video) }
        do {
            let mic = try Microphone(preset: preset)
            let adapt = try PCMConverter(from: mic.rate, to: Double(preset.rate))
            try await waitForInput(mic)
            if preset.hasVideo {
                camera = try CameraInput(
                    preset: preset, capture: { [cameraLane] frame, time in cameraLane.accept(frame, time) },
                    loss: output.error)
            }
            queue.sync {
                audio = mic
                rate = preset.rate
                converter = adapt
                expectVideo = preset.hasVideo
                preview = true
                lastInput = ticksUs()
                lastDrops = asDropped(mic.buffer.ptr)
                broken = false
                muted = false
                let t = DispatchSource.makeTimerSource(queue: queue)
                t.schedule(deadline: .now(), repeating: .milliseconds(6), leeway: .milliseconds(1))
                t.setEventHandler { [weak self] in self?.drain() }
                tick = t
                t.resume()
            }
        } catch {
            await close()
            throw error
        }
    }
    private func waitForInput(_ mic: Microphone) async throws {
        var sample = [Float](repeating: 0, count: 8192)
        for _ in 0..<120 {
            if asPop(mic.buffer.ptr, &sample, 8192) > 0 { return }
            try await Task.sleep(for: .milliseconds(20))
        }
        throw StudioError("Kein Signal vom Audiogerät. Prüfe Gerät, Freigabe und Systemton.")
    }
    func latencyNote() -> String? {
        let mic = queue.sync { audio }
        return mic?.latencyNote
    }
    func selectedDevices() -> (mic: String, camera: String) {
        queue.sync { (audio?.deviceID ?? "", camera?.deviceID ?? "") }
    }
    func switchTo(_ preset: Preset) async throws {
        let mic = try Microphone(preset: preset, initiallyMuted: true)
        let adapt = try PCMConverter(from: mic.rate, to: Double(preset.rate))
        try await waitForInput(mic)
        let old = try queue.sync { () throws -> Microphone? in
            let previous = audio
            try boundary()
            previous?.silence(true)
            mic.silence(muted)
            audio = mic
            converter = adapt
            lastDrops = asDropped(mic.buffer.ptr)
            // Discard warm-up samples so switching never duplicates the overlap.
            var warmup = [Float](repeating: 0, count: 8192)
            while asPop(mic.buffer.ptr, &warmup, 8192) > 0 {}
            lastInput = ticksUs()
            broken = false
            return previous
        }
        old?.stop()
    }
    func mute(_ on: Bool) {
        queue.sync {
            guard on != muted else { return }
            if on { audio?.silence(true) }
            do { try boundary() } catch { fault(error.localizedDescription) }
            muted = on
            if !on { audio?.silence(false) }
            liveBytes = Data()
        }
    }
    // Consume every block already delivered, not just the first 8192
    // frames. Avoid chasing newly arriving audio across this boundary.
    private func boundary() throws {
        guard let mic = audio, let converter else { return }
        var left = asBuffered(mic.buffer.ptr)
        var frames = [Float](repeating: 0, count: 8192)
        while left > 0 {
            let count = asPop(mic.buffer.ptr, &frames, min(left, 8192))
            try checkStudio(count > 0, "Die Mikrofonspur ist unvollständig.")
            left -= count
            lastInput = ticksUs()
            try feed(converter.pcm(Array(frames.prefix(Int(count)))))
        }
        try feed(converter.finish())
        let losses = asDropped(mic.buffer.ptr)
        if losses > lastDrops {
            lastDrops = losses
            if current != nil {
                throw StudioError(
                    "Das Mikrofon hat Audiodaten verloren. Die gesicherten Abschnitte bleiben erhalten.")
            }
        }
    }
    private func drain() {
        guard let mic = audio, let converter, !broken else { return }
        let losses = asDropped(mic.buffer.ptr)
        if losses > lastDrops {
            lastDrops = losses
            if current != nil {
                fault("Das Mikrofon meldet eine Unterbrechung. Gesicherte Abschnitte bleiben erhalten.")
                return
            }
        }
        var frames = [Float](repeating: 0, count: 8192)
        let count = Int(asPop(mic.buffer.ptr, &frames, 8192))
        if count > 0 {
            lastInput = ticksUs()
            do { try feed(converter.pcm(Array(frames.prefix(count)))) } catch { fault(error.localizedDescription) }
        } else if ticksUs() - lastInput > 1_500_000 {
            fault("Das Mikrofon liefert keine Daten mehr. Bitte wähle das Gerät erneut.")
        }
    }
    private func fault(_ why: String) {
        if !broken {
            broken = true
            output.error(why)
        }
    }
    private func feed(_ chunk: Data) throws {
        guard preview else { return }
        let payload = muted ? Data(count: chunk.count) : chunk
        try pcm?.push(payload)
        liveBytes.append(payload)
        if liveBytes.count >= rate / 16 {
            let peak = liveBytes.withUnsafeBytes { (b: UnsafeRawBufferPointer) -> Float in
                b.bindMemory(to: Int16.self).reduce(Float(0)) { max($0, abs(Float($1) / 32768)) }
            }
            output.audio(liveBytes, rate, peak)
            liveBytes = Data()
        }
    }
    func start(_ room: Studio, id: String, title: String, start: Int64, elapsed: Int64 = 0) throws {
        try StudioPaths.writable(store.root)
        try queue.sync {
            try checkStudio(current == nil && preview && !broken, "Starte zuerst die Gerätevorschau.")
            try boundary()
            try checkStudio(!broken, "Kein Tonsignal.")
            try store.start(room, id: id, title: title, start: start)
            current = id
            started = ticksUs() - max(0, elapsed) * 1000
            pcm = AudioWriter(
                journal: store, take: id, member: room.member, rate: rate, offsetUs: max(0, elapsed) * 1000)
            if expectVideo { cameraLane.begin(store, room, id, started) }
            displayLane.begin(store, room, id, started)
        }
    }
    func stop(note: String = "") throws -> String? {
        var reasons = note.isEmpty ? [String]() : [note]
        let stamp = ticksUs()
        let id = queue.sync { () -> String? in
            guard let id = current else { return nil }
            do { try boundary() } catch { reasons.append(error.localizedDescription) }
            do { try pcm?.finish() } catch { reasons.append(error.localizedDescription) }
            current = nil
            pcm = nil
            return id
        }
        guard let id else { return nil }
        for lane in [cameraLane, displayLane] {
            do { try lane.finish(stamp) } catch { reasons.append(error.localizedDescription) }
        }
        let parts = try store.parts(id)
        if !parts.contains(where: { $0.track == .audio }) {
            reasons.append("Vor dem Stopp wurde kein Tonabschnitt gesichert.")
        }
        if expectVideo && !parts.contains(where: { $0.track == .video }) {
            reasons.append("Kamera hat kein Bild geliefert.")
        }
        try store.close(id, note: reasons.joined(separator: " "))
        return id
    }
    func share(_ id: CGDirectDisplayID) async throws {
        let source = ScreenInput(
            capture: { [displayLane] frame, time in displayLane.accept(frame, time) }, ended: output.shareEnded)
        try await source.start(id)
        screen = source
    }
    func unshare() async throws {
        let old = screen
        screen = nil
        try await old?.stop()
        try displayLane.finish(ticksUs(), stopShare: true)
    }
    func close() async {
        if queue.sync(execute: { current != nil }) { _ = try? stop(note: "Sitzung beendet.") }
        try? await unshare()
        camera?.stop()
        camera = nil
        let old = queue.sync { () -> Microphone? in
            tick?.cancel()
            tick = nil
            demo?.cancel()
            demo = nil
            defer {
                audio = nil
                converter = nil
                preview = false
                liveBytes = Data()
                isTesting = false
            }
            return audio
        }
        old?.stop()
    }
    #if DEBUG
    func testInput(preset: Preset) {
        queue.sync {
            isTesting = true
            rate = preset.rate
            expectVideo = preset.hasVideo
            preview = true
            broken = false
            muted = false
            let t = DispatchSource.makeTimerSource(queue: queue)
            var slot = 0
            t.schedule(deadline: .now(), repeating: .milliseconds(20))
            t.setEventHandler { [weak self] in
                guard let self else { return }
                do {
                    let n = self.rate / 50
                    try self.feed(PCMConverter.encode(Signal.pcm(slot * n, length: n, rate: Double(self.rate))))
                    if self.expectVideo && slot % 3 == 0 {
                        self.cameraLane.accept(try Signal.frame(slot, width: 640, height: 360), ticksUs())
                    }
                    slot += 1
                } catch { self.output.error(error.localizedDescription) }
            }
            demo = t
            t.resume()
        }
    }
    func testScreen(_ index: Int) throws { displayLane.accept(try Signal.frame(index), ticksUs()) }
    #endif
}
