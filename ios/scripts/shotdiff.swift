// Compares screenshots taken a moment apart and prints where consecutive ones differ, as horizontal bands in
// points, so anything that moves when it should be still shows in the CI log.
//   xcrun swiftc -O -o shotdiff ios/scripts/shotdiff.swift && ./shotdiff a.png b.png c.png ...
import CoreGraphics
import Foundation
import ImageIO

struct Bitmap {
    let width: Int
    let height: Int
    let pixels: [UInt32]
}

func load(_ path: String) -> Bitmap? {
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return nil }
    let w = image.width, h = image.height
    var pixels = [UInt32](repeating: 0, count: w * h)
    let drawn: Bool = pixels.withUnsafeMutableBytes { raw in
        guard let ctx = CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return false }
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        return true
    }
    return drawn ? Bitmap(width: w, height: h, pixels: pixels) : nil
}

/// True when two pixels differ by more than a little in any channel.
@inline(__always) func differs(_ a: UInt32, _ b: UInt32) -> Bool {
    if a == b { return false }
    for shift in stride(from: 0, to: 32, by: 8) {
        let x = Int((a >> UInt32(shift)) & 0xFF), y = Int((b >> UInt32(shift)) & 0xFF)
        if abs(x - y) > 12 { return true }
    }
    return false
}

struct Band {
    var top: Int
    var bottom: Int
    var left: Int
    var right: Int
    var count: Int
}

func compare(_ a: Bitmap, _ b: Bitmap) -> (changed: Int, bands: [Band]) {
    guard a.width == b.width, a.height == b.height else { return (-1, []) }
    var bands: [Band] = []
    var changed = 0
    var current: Band?
    var lastRow = -100
    for y in 0..<a.height {
        var left = Int.max, right = -1, n = 0
        let row = y * a.width
        for x in 0..<a.width where differs(a.pixels[row + x], b.pixels[row + x]) {
            n += 1
            if x < left { left = x }
            right = x
        }
        guard n > 0 else { continue }
        changed += n
        if var c = current, y - lastRow <= 8 {
            c.bottom = y
            c.left = min(c.left, left)
            c.right = max(c.right, right)
            c.count += n
            current = c
        } else {
            if let c = current { bands.append(c) }
            current = Band(top: y, bottom: y, left: left, right: right, count: n)
        }
        lastRow = y
    }
    if let c = current { bands.append(c) }
    return (changed, bands)
}

let paths = Array(CommandLine.arguments.dropFirst())
guard paths.count >= 2 else {
    print("usage: shotdiff a.png b.png [c.png ...]")
    exit(2)
}
let images = paths.map(load)
let scale = Double(images.compactMap { $0?.width }.first.map { $0 >= 1000 ? 3 : 2 } ?? 3)
func pt(_ px: Int) -> Int { Int((Double(px) / scale).rounded()) }

for i in 1..<paths.count {
    let from = (paths[i - 1] as NSString).lastPathComponent, to = (paths[i] as NSString).lastPathComponent
    guard let a = images[i - 1], let b = images[i] else {
        print("\(from) -> \(to): could not read")
        continue
    }
    let (changed, bands) = compare(a, b)
    if changed < 0 {
        print("\(from) -> \(to): sizes differ")
    } else if changed == 0 {
        print("\(from) -> \(to): identical")
    } else {
        let list = bands.map { "y \(pt($0.top))-\(pt($0.bottom)) x \(pt($0.left))-\(pt($0.right)) (\($0.count) px)" }
        print("\(from) -> \(to): \(changed) px changed in \(bands.count) band(s), points: " + list.joined(separator: "; "))
    }
}
