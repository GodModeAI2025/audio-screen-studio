import AVFoundation
import AudioToolbox
import CoreAudio
import CoreMedia
import Foundation
import ScreenCaptureKit

struct DeviceChoice: Identifiable, Hashable, Sendable {
    let id: String
    let name: String
    var number: AudioDeviceID = 0
}
struct Preset: Codable, Hashable, Sendable {
    var mic = ""
    var camera = ""
    var resolution = "1080p"
    var rate = 48000
    var layout = "Raster"
    var branding = ""
    var monitor = false
    var hasVideo: Bool { resolution != "audio" }
}

enum Devices {
    static func microphones() -> [DeviceChoice] {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        let system = AudioObjectID(kAudioObjectSystemObject)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &size) == noErr else { return [] }
        var devices = [AudioDeviceID](repeating: 0, count: Int(size) / MemoryLayout<AudioDeviceID>.stride)
        guard AudioObjectGetPropertyData(system, &address, 0, nil, &size, &devices) == noErr else { return [] }
        return devices.compactMap { device in
            var inputs = AudioObjectPropertyAddress(
                mSelector: kAudioDevicePropertyStreams, mScope: kAudioDevicePropertyScopeInput,
                mElement: kAudioObjectPropertyElementMain)
            var length: UInt32 = 0
            guard AudioObjectGetPropertyDataSize(device, &inputs, 0, nil, &length) == noErr, length > 0 else {
                return nil
            }
            func property(_ selector: AudioObjectPropertySelector) -> String? {
                var query = AudioObjectPropertyAddress(
                    mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal,
                    mElement: kAudioObjectPropertyElementMain)
                var out: Unmanaged<CFString>?
                var bytes = UInt32(MemoryLayout.size(ofValue: out))
                guard AudioObjectGetPropertyData(device, &query, 0, nil, &bytes, &out) == noErr else { return nil }
                return out?.takeRetainedValue() as String?
            }
            guard let id = property(kAudioDevicePropertyDeviceUID), let name = property(kAudioObjectPropertyName)
            else { return nil }
            return DeviceChoice(id: id, name: name, number: device)
        }
    }
    static func cameras() -> [DeviceChoice] {
        AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInWideAngleCamera, .external, .continuityCamera], mediaType: .video,
            position: .unspecified
        ).devices.map { DeviceChoice(id: $0.uniqueID, name: $0.localizedName) }
    }
    static func authorize(_ type: AVMediaType) async throws {
        let label = type == .audio ? "Mikrofon" : "Kamera"
        let allowed: Bool
        switch AVCaptureDevice.authorizationStatus(for: type) {
        case .authorized: allowed = true
        case .notDetermined: allowed = await AVCaptureDevice.requestAccess(for: type)
        default: allowed = false
        }
        try checkStudio(
            allowed,
            "\(label) ist gesperrt. Erlaube den Zugriff in den Systemeinstellungen unter Datenschutz & Sicherheit.")
    }
}

final class SampleRing: @unchecked Sendable {
    let ptr: OpaquePointer
    init() throws {
        guard let p = asCreate(1 << 20) else { throw StudioError("Kein Speicher für den Audiopuffer.") }
        ptr = p
    }
    deinit { asDestroy(ptr) }
}
final class Microphone: @unchecked Sendable {
    let engine = AVAudioEngine(), buffer: SampleRing
    let rate: Double
    let deviceID: String
    private let monitors: Bool
    private var installed = false
    init(preset: Preset, initiallyMuted: Bool = false) throws {
        buffer = try SampleRing()
        monitors = preset.monitor
        asMute(buffer.ptr, initiallyMuted)
        let input = engine.inputNode
        if !preset.mic.isEmpty {
            guard var id = Devices.microphones().first(where: { $0.id == preset.mic })?.number,
                let unit = input.audioUnit,
                AudioUnitSetProperty(
                    unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &id,
                    UInt32(MemoryLayout<AudioDeviceID>.size)) == noErr
            else {
                throw StudioError("Das gewählte Mikrofon ist nicht angeschlossen. Wähle eine andere Quelle.")
            }
        }
        var selected = AudioDeviceID(0)
        var size = UInt32(MemoryLayout<AudioDeviceID>.size)
        if let unit = input.audioUnit,
            AudioUnitGetProperty(
                unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &selected, &size) == noErr
        {
            deviceID = Devices.microphones().first(where: { $0.number == selected })?.id ?? preset.mic
        } else {
            deviceID = preset.mic
        }
        let format = input.outputFormat(forBus: 0)
        try checkStudio(
            format.sampleRate >= 8000 && format.channelCount > 0 && format.commonFormat == .pcmFormatFloat32
                && !format.isInterleaved, "Kein verarbeitbarer Mikrofonkanal verfügbar.")
        rate = format.sampleRate
        let ring = buffer
        input.installTap(onBus: 0, bufferSize: 512, format: format) { frames, time in
            guard let channel = frames.floatChannelData?[0] else { return }
            asPush(ring.ptr, channel, frames.frameLength, time.isSampleTimeValid ? time.sampleTime : Int64.min)
        }
        installed = true
        if preset.monitor {
            let mixer = engine.mainMixerNode
            engine.connect(input, to: mixer, format: format)
            mixer.outputVolume = initiallyMuted ? 0 : 0.65
        }
        engine.prepare()
        try engine.start()
    }
    var latencyNote: String? {
        guard monitors, engine.isRunning else { return nil }
        func describe(_ time: TimeInterval) -> String {
            guard time.isFinite, time > 0 else { return "unbekannt" }
            return (time * 1000).formatted(.number.precision(.fractionLength(1))) + " ms"
        }
        let input = describe(engine.inputNode.presentationLatency)
        let output = describe(engine.outputNode.presentationLatency)
        return
            "Gerätelatenz laut Core Audio · Eingang \(input), Ausgang \(output). Die Gesamtverzögerung beim Mithören kann höher sein."
    }
    func silence(_ value: Bool) {
        asMute(buffer.ptr, value)
        if monitors { engine.mainMixerNode.outputVolume = value ? 0 : 0.65 }
    }
    func stop() {
        if installed {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
            installed = false
        }
    }
    deinit { stop() }
}

final class CameraInput: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    private let queue = DispatchQueue(label: "studio.camera", qos: .userInitiated)
    private let session = AVCaptureSession()
    private var monitor: NSObjectProtocol?
    private(set) var deviceID = ""
    private let capture: @Sendable (CVPixelBuffer, Int64) -> Void
    private let loss: @Sendable (String) -> Void
    init(
        preset: Preset, capture: @escaping @Sendable (CVPixelBuffer, Int64) -> Void,
        loss: @escaping @Sendable (String) -> Void
    ) throws {
        self.capture = capture
        self.loss = loss
        super.init()
        guard
            let camera = preset.camera.isEmpty
                ? AVCaptureDevice.default(for: .video) : AVCaptureDevice(uniqueID: preset.camera)
        else { throw StudioError("Kamera nicht angeschlossen.") }
        deviceID = camera.uniqueID
        let input = try AVCaptureDeviceInput(device: camera)
        try checkStudio(session.canAddInput(input), "Kamera ist nicht verfügbar.")
        session.addInput(input)
        let resolution: AVCaptureSession.Preset =
            switch preset.resolution {
            case "2160p": .hd4K3840x2160
            case "720p": .hd1280x720
            default: .hd1920x1080
            }
        try checkStudio(
            session.canSetSessionPreset(resolution),
            "Die gewählte Auflösung ist mit dieser Kamera nicht möglich. Versuche 720p.")
        session.sessionPreset = resolution
        let out = AVCaptureVideoDataOutput()
        out.videoSettings = [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        ]
        out.alwaysDiscardsLateVideoFrames = false
        out.setSampleBufferDelegate(self, queue: queue)
        try checkStudio(session.canAddOutput(out), "Kein Kameraausgang verfügbar.")
        session.addOutput(out)
        monitor = NotificationCenter.default.addObserver(
            forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: nil
        ) { [weak self] notification in
            let detail =
                (notification.userInfo?[AVCaptureSessionErrorKey] as? NSError)?.localizedDescription
                ?? "Prüfe die Kamera."
            self?.loss("Das Kamerabild wurde unterbrochen. " + detail)
        }
        session.startRunning()
        try checkStudio(session.isRunning, "Kamera konnte nicht gestartet werden.")
    }
    func captureOutput(
        _ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection
    ) {
        if let frame = CMSampleBufferGetImageBuffer(sample) { capture(frame, ticksUs()) }
    }
    func captureOutput(
        _ output: AVCaptureOutput, didDrop sample: CMSampleBuffer, from connection: AVCaptureConnection
    ) {
        loss("Die Kamera hat ein Bild ausgelassen. Bitte Auflösung und Geräteverbindung prüfen.")
    }
    func stop() {
        if let monitor {
            NotificationCenter.default.removeObserver(monitor)
            self.monitor = nil
        }
        session.stopRunning()
    }
    deinit { if let monitor { NotificationCenter.default.removeObserver(monitor) } }
}

final class ScreenInput: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private let queue = DispatchQueue(label: "studio.display", qos: .userInitiated)
    private var stream: SCStream?
    private let capture: @Sendable (CVPixelBuffer, Int64) -> Void
    private let ended: @Sendable (String) -> Void
    init(capture: @escaping @Sendable (CVPixelBuffer, Int64) -> Void, ended: @escaping @Sendable (String) -> Void) {
        self.capture = capture
        self.ended = ended
    }
    static func screens() async throws -> [SCDisplay] {
        try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true).displays
    }
    func start(_ displayID: CGDirectDisplayID) async throws {
        let info = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        guard let display = info.displays.first(where: { $0.displayID == displayID }) else {
            throw StudioError("Der gewählte Bildschirm ist nicht mehr verfügbar.")
        }
        let own = info.applications.filter { $0.processID == ProcessInfo.processInfo.processIdentifier }
        try checkStudio(
            !own.isEmpty,
            "Private Notizen lassen sich gerade nicht sicher ausschließen. Freigabe wurde abgebrochen.")
        // Exclude the whole application, including future prompter and settings windows.
        let filter = SCContentFilter(display: display, excludingApplications: own, exceptingWindows: [])
        let cfg = SCStreamConfiguration()
        let scale = min(2.0, Double(2560) / Double(max(display.width, display.height)))
        cfg.width = Int(Double(display.width) * scale) / 2 * 2
        cfg.height = Int(Double(display.height) * scale) / 2 * 2
        cfg.minimumFrameInterval = CMTime(value: 1, timescale: 24)
        cfg.queueDepth = 5
        cfg.showsCursor = true
        cfg.capturesAudio = false
        cfg.pixelFormat = kCVPixelFormatType_32BGRA
        let s = SCStream(filter: filter, configuration: cfg, delegate: self)
        try s.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
        try await s.startCapture()
        stream = s
    }
    func stream(_ stream: SCStream, didStopWithError error: Error) { ended(error.localizedDescription) }
    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen,
            let a = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false)
                as? [[SCStreamFrameInfo: Any]],
            let state = a.first?[.status] as? Int, state == SCFrameStatus.complete.rawValue,
            let frame = sample.imageBuffer
        else { return }
        capture(frame, ticksUs())
    }
    func stop() async throws {
        let old = stream
        stream = nil
        try await old?.stopCapture()
    }
}
