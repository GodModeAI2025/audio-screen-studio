import AVFoundation
import Foundation

enum Signal {
    static func pcm(_ start: Int, length: Int, hz: Double = 440, rate: Double = 48000) -> [Float] {
        (start..<(start + length)).map { Float(0.23 * sin(2 * Double.pi * hz * Double($0) / rate)) }
    }
    static func frame(_ i: Int, width: Int = 320, height: Int = 180) throws -> CVPixelBuffer {
        var raw: CVPixelBuffer?
        let result = CVPixelBufferCreate(
            kCFAllocatorDefault, width, height, kCVPixelFormatType_32BGRA,
            [kCVPixelBufferIOSurfacePropertiesKey: [:] as NSDictionary] as CFDictionary, &raw)
        guard result == kCVReturnSuccess, let buffer = raw else { throw StudioError("Kein Testbild.") }
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        let stride = CVPixelBufferGetBytesPerRow(buffer)
        for y in 0..<height {
            let line = CVPixelBufferGetBaseAddress(buffer)!.advanced(by: y * stride).assumingMemoryBound(
                to: UInt32.self)
            let color = UInt32(0xff00_2244) | (UInt32((y + i) % 210) << 16)
            line.initialize(repeating: color, count: width)
            let bar = i % (width - 15)
            (line + bar).update(repeating: 0xff56_e7bc, count: 14)
            if y < height / 5 {
                for b in 0..<12 where ((i >> b) & 1) != 0 {
                    (line + b * width / 12).update(repeating: 0xffff_ffff, count: width / 16)
                }
            }
        }
        return buffer
    }
}
