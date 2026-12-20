import AVFoundation
import Foundation

@main struct RateTest {
    static func main() throws {
        let ring = asCreate(1 << 15)!
        defer { asDestroy(ring) }
        var next: Int64 = 0
        for (rate, output) in [(44100, 48000), (48000, 44100), (96000, 48000), (48000, 48000)] {
            let converter = try PCMConverter(from: Double(rate), to: Double(output))
            for cycle in 0...1 {
                let sine = Signal.pcm(0, length: rate * 3, hz: 710, rate: Double(rate))
                var data = Data()
                var i = 0
                for n in [511, 127, 769, 256, 512, 1024, 211, 256, 4096, 8191] {
                    let input = Array(sine[i..<(i + n)])
                    guard asPush(ring, input, UInt32(n), next) == n else {
                        print("Ring voll")
                        exit(1)
                    }
                    i += n
                    next += Int64(n)
                }
                precondition(asBuffered(ring) == i)
                var drain = [Float](repeating: 0, count: 8192)
                var received = 0
                while true {
                    let n = asPop(ring, &drain, 8192)
                    if n == 0 { break }
                    received += Int(n)
                    data.append(try converter.pcm(Array(drain.prefix(Int(n)))))
                }
                guard received == i, asDropped(ring) == 0, asBuffered(ring) == 0 else {
                    print("Ring unvollständig")
                    exit(1)
                }
                while i < sine.count {
                    let count = min(cycle == 0 ? 511 : 1024, sine.count - i)
                    data.append(try converter.pcm(Array(sine[i..<i + count])))
                    i += count
                }
                data.append(try converter.finish())
                guard data.count == output * 6 else {
                    print("FAIL \(rate) → \(output) · \(data.count/2) statt \(output*3)")
                    exit(1)
                }
                let ideal = Signal.pcm(0, length: output * 3, hz: 710, rate: Double(output))
                let peak = data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) -> Double in
                    let shorts = bytes.bindMemory(to: Int16.self)
                    var peak = 0.0
                    for frame in 64..<(shorts.count - 64) {
                        peak = max(peak, abs(Double(shorts[frame]) / 32767 - Double(ideal[frame])))
                    }
                    return peak
                }
                guard peak < 0.0007 else {
                    print("FAIL Tonsprung · \(peak)")
                    exit(1)
                }
                let last = data.suffix(100).withUnsafeBytes {
                    $0.bindMemory(to: Int16.self).map { abs(Int($0)) }.max() ?? 0
                }
                guard last > 7000 else {
                    print("Fehlendes Tonsignal am Ende")
                    exit(1)
                }
                print("PASS \(rate) → \(output) · Folge \(cycle+1) mit \(data.count/2) Samples.")
            }
        }
    }
}
