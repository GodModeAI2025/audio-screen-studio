// Standalone icon artwork for the local build, drawn in AppKit.
import AppKit
import Foundation

let dst = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try FileManager.default.createDirectory(at: dst, withIntermediateDirectories: true)
func colour(_ hex: Int, _ a: CGFloat = 1) -> NSColor {
    NSColor(
        srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255,
        blue: CGFloat(hex & 255) / 255, alpha: a)
}
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let image = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        let canvas = NSGraphicsContext(bitmapImageRep: image)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = canvas
        canvas.cgContext.scaleBy(x: CGFloat(pixels) / 1024, y: CGFloat(pixels) / 1024)
        let bounds = NSRect(x: 100, y: 100, width: 824, height: 824)
        let plate = NSBezierPath(roundedRect: bounds, xRadius: 188, yRadius: 188)
        NSGraphicsContext.saveGraphicsState()
        let shadow = NSShadow()
        shadow.shadowOffset = NSSize(width: 0, height: -13)
        shadow.shadowBlurRadius = 24
        shadow.shadowColor = colour(0x080C16, 0.42)
        shadow.set()
        colour(0x101422).setFill()
        plate.fill()
        NSGraphicsContext.restoreGraphicsState()
        NSGradient(colors: [colour(0x141528), colour(0x152643), colour(0x183E4B)])!.draw(in: plate, angle: 73)
        NSGraphicsContext.saveGraphicsState()
        plate.addClip()
        NSGradient(starting: colour(0x8559F6, 0.65), ending: colour(0x8559F6, 0))!.draw(
            fromCenter: NSPoint(x: 160, y: 150), radius: 0, toCenter: NSPoint(x: 160, y: 150), radius: 550,
            options: [])
        NSGradient(starting: colour(0x00E8CD, 0.43), ending: colour(0x00E8CD, 0))!.draw(
            fromCenter: NSPoint(x: 890, y: 870), radius: 0, toCenter: NSPoint(x: 890, y: 870), radius: 610,
            options: [])
        NSGraphicsContext.restoreGraphicsState()
        colour(0xCEFBFF, 0.3).setStroke()
        plate.lineWidth = 7
        plate.stroke()
        if pixels >= 64 {
            for j in 0...6 {
                let arc = NSBezierPath(
                    ovalIn: NSRect(x: 155 + 8 * j, y: 360 + 12 * j, width: 714 - 16 * j, height: 304 - 24 * j))
                let t = AffineTransform(translationByX: 512, byY: 512)
                var pose = t
                pose.rotate(byDegrees: CGFloat(11 * j - 29))
                pose.translate(x: -512, y: -512)
                arc.transform(using: pose)
                arc.lineWidth = 3
                colour(0xC6C9FF, 0.11).setStroke()
                arc.stroke()
            }
        }
        let heights: [CGFloat] = [125, 343, 213, 527, 332, 414, 140]
        let colours = [0x92FFF2, 0x68F0D8, 0x88E5FF, 0xFCFCFF, 0xCCC5FF, 0xB49AFF, 0xE2B9FF]
        for (i, h) in heights.enumerated() {
            let frame = NSRect(x: 512 + CGFloat(i - 3) * 90 - 32, y: 512 - h / 2, width: 64, height: h)
            let path = NSBezierPath(roundedRect: frame, xRadius: 32, yRadius: 32)
            NSGradient(starting: colour(colours[i], 0.85), ending: colour(colours[i]))!.draw(in: path, angle: 90)
        }
        let point = NSBezierPath(ovalIn: NSRect(x: 734, y: 742, width: 92, height: 92))
        colour(0xFF755C).setFill()
        point.fill()
        NSGraphicsContext.restoreGraphicsState()
        let file = "icon_\(size)x\(size)" + (scale == 1 ? "" : "@2x") + ".png"
        try image.representation(using: .png, properties: [:])!.write(to: dst.appendingPathComponent(file))
    }
}
