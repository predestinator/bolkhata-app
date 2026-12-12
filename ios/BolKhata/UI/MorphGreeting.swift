import SwiftUI
import UIKit

/// A greeting that says, in one Indian language after another, that the app has no language.
/// Between two sentences the letters gather into a single letter of a third script, then spread out into the
/// next sentence: dots converging and diverging, with a shadow that lengthens and a light that blooms.
/// With Reduce Motion on, the sentences simply cross-fade.
struct MorphGreeting: View {
    struct Phrase {
        let text: String
        let lang: String
        /// The first vowel of the script, used as the bridge between two other sentences.
        let letter: String
    }

    /// Adjacent sentences are always in different scripts.
    nonisolated static let phrases: [Phrase] = [
        Phrase(text: "इस ऐप की कोई भाषा नहीं। बस बोलिए।", lang: "hi", letter: "अ"),
        Phrase(text: "This app has no language. Just speak.", lang: "en", letter: "A"),
        Phrase(text: "এই অ্যাপের কোনো ভাষা নেই। শুধু বলুন।", lang: "bn", letter: "অ"),
        Phrase(text: "இந்தச் செயலிக்கு மொழி இல்லை. பேசினால் போதும்.", lang: "ta", letter: "அ"),
        Phrase(text: "या ॲपला कोणतीही भाषा नाही. फक्त बोला.", lang: "mr", letter: "ळ"),
        Phrase(text: "આ એપની કોઈ ભાષા નથી. બસ બોલો.", lang: "gu", letter: "અ"),
        Phrase(text: "ఈ యాప్‌కు భాష లేదు. మాట్లాడితే చాలు.", lang: "te", letter: "అ"),
        Phrase(text: "اس ایپ کی کوئی زبان نہیں۔ بس بولیے۔", lang: "ur", letter: "ا"),
        Phrase(text: "ಈ ಆ್ಯಪ್‌ಗೆ ಯಾವುದೇ ಭಾಷೆ ಇಲ್ಲ. ಮಾತಾಡಿದರೆ ಸಾಕು.", lang: "kn", letter: "ಅ"),
        Phrase(text: "ਇਸ ਐਪ ਦੀ ਕੋਈ ਭਾਸ਼ਾ ਨਹੀਂ। ਬੱਸ ਬੋਲੋ।", lang: "pa", letter: "ਅ"),
        Phrase(text: "ഈ ആപ്പിന് ഭാഷയില്ല. സംസാരിച്ചാൽ മതി.", lang: "ml", letter: "അ"),
        Phrase(text: "ଏହି ଆପ୍‌ର କୌଣସି ଭାଷା ନାହିଁ। କେବଳ କୁହନ୍ତୁ।", lang: "or", letter: "ଅ"),
    ]

    /// Which sentence to start with (the shop's own language first).
    var startLang: String = "hi"
    /// Stops the animation while something covers the greeting (the live stage, the check card, another page), so it
    /// never takes frames from what is on screen.
    var paused = false

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.displayScale) private var displayScale
    @State private var cache = MorphCache()
    @State private var start = Date()
    @State private var calmIndex = 0

    nonisolated static let hold: TimeInterval = 2.8
    nonisolated static let morph: TimeInterval = 1.7
    nonisolated static var period: TimeInterval { hold + morph }

    private var firstIndex: Int { Self.phrases.firstIndex { $0.lang == startLang } ?? 0 }

    var body: some View {
        GeometryReader { geo in
            Group {
                if reduceMotion {
                    calm
                } else {
                    TimelineView(.animation(minimumInterval: 1.0 / 60, paused: paused)) { timeline in
                        canvas(at: timeline.date, width: geo.size.width, height: geo.size.height)
                    }
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .task(id: geo.size.width) { await warm(width: geo.size.width) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: Self.phrases[firstIndex].text))
        .onAppear { start = Date() }
    }

    /// Draws and samples every sentence and letter ahead of time, one per frame, so the first pass through the
    /// languages never stalls the animation while a new sentence is being rendered.
    private func warm(width: CGFloat) async {
        guard !reduceMotion, width > 0 else { return }
        let style = MorphStyle(scheme: colorScheme, typeSize: typeSize, width: width, scale: displayScale)
        let n = Self.phrases.count
        for i in 0..<n {
            let k = (firstIndex + i) % n
            _ = cache.shape(phrase: k, style: style)
            try? await Task.sleep(for: .milliseconds(20))
            _ = cache.letter(k, style: style)
            try? await Task.sleep(for: .milliseconds(20))
            if Task.isCancelled { return }
        }
    }

    // MARK: Reduce Motion

    private var calm: some View {
        let phrase = Self.phrases[(firstIndex + calmIndex) % Self.phrases.count]
        return Text(verbatim: phrase.text)
            .font(.title.weight(.semibold))
            .multilineTextAlignment(.center)
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 24)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .id(calmIndex)
            .transition(.opacity)
            .task {
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(Self.period))
                    withAnimation(.easeInOut(duration: 0.8)) { calmIndex += 1 }
                }
            }
    }

    // MARK: Particles

    private func canvas(at date: Date, width: CGFloat, height: CGFloat) -> some View {
        let n = Self.phrases.count
        let elapsed = max(0, date.timeIntervalSince(start))
        let step = Int(elapsed / Self.period)
        let t = elapsed - Double(step) * Self.period
        let k = (firstIndex + step) % n
        let style = MorphStyle(scheme: colorScheme, typeSize: typeSize, width: width, scale: displayScale)
        let a = cache.shape(phrase: k, style: style)
        let b = cache.shape(phrase: (k + 1) % n, style: style)
        let bridge = cache.letter((k + 2) % n, style: style)
        let frame = MorphFrame.at(t: t, a: a, bridge: bridge, b: b)
        let ink = style.ink
        let glowColor = Theme.orange
        let isDark = style.dark
        return Canvas { ctx, size in
            func place(_ s: MorphShape) -> CGRect {
                CGRect(x: (size.width - s.size.width) / 2, y: (size.height - s.size.height) / 2, width: s.size.width, height: s.size.height)
            }
            if frame.textAlpha > 0, let shown = frame.text, let image = shown.image {
                var c = ctx
                c.opacity = frame.textAlpha
                c.draw(Image(uiImage: image), in: place(shown))
            }
            guard frame.dotAlpha > 0, !frame.points.isEmpty else { return }
            let center = CGPoint(x: size.width / 2, y: size.height / 2)
            var dots = Path()
            let r = frame.radius
            for p in frame.points {
                let x = center.x + p.x, y = center.y + p.y
                dots.addEllipse(in: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2))
            }
            // shadow: falls further away as the dots gather
            var shadow = ctx
            shadow.opacity = 0.28 * frame.dotAlpha * frame.shadow
            shadow.addFilter(.blur(radius: 1 + 3 * frame.shadow))
            shadow.translateBy(x: 5 * frame.shadow, y: 7 * frame.shadow)
            shadow.fill(dots, with: .color(Theme.brown))
            // the dots themselves
            var core = ctx
            core.opacity = frame.dotAlpha
            core.fill(dots, with: .color(ink))
            // light: blooms when the letters meet
            if frame.glow > 0.02 {
                ctx.drawLayer { layer in
                    layer.opacity = frame.dotAlpha * frame.glow
                    layer.addFilter(.blur(radius: 2 + 7 * frame.glow))
                    layer.blendMode = isDark ? .plusLighter : .normal
                    layer.fill(dots, with: .color(glowColor))
                }
            }
        }
    }
}

/// Everything that changes how a sentence is drawn.
struct MorphStyle: Hashable {
    let dark: Bool
    let fontSize: CGFloat
    let width: CGFloat
    let scale: CGFloat

    @MainActor
    init(scheme: ColorScheme, typeSize: DynamicTypeSize, width: CGFloat, scale: CGFloat) {
        dark = scheme == .dark
        let base = UIFontMetrics(forTextStyle: .title1).scaledValue(for: 28, compatibleWith: UITraitCollection(preferredContentSizeCategory: typeSize.uiCategory))
        fontSize = min(base, 44)
        self.width = max(120, (width - 48).rounded())
        self.scale = max(1, scale)
    }

    var ink: Color { dark ? Theme.cream : Theme.brown }
    var uiInk: UIColor { dark ? UIColor(red: 0.96, green: 0.94, blue: 0.91, alpha: 1) : UIColor(red: 0.165, green: 0.118, blue: 0.09, alpha: 1) }
}

/// A sentence or a letter, ready to draw: the crisp image, and dots sampled from its ink.
struct MorphShape {
    let size: CGSize
    let image: UIImage?
    /// Dot positions relative to the shape's centre, sorted by angle around the centre.
    let points: [CGPoint]
    let step: CGFloat
}

@MainActor
final class MorphCache {
    private var shapes: [String: MorphShape] = [:]

    func shape(phrase i: Int, style: MorphStyle) -> MorphShape {
        let key = "p\(i)-\(style.hashValue)"
        if let s = shapes[key] { return s }
        let font = UIFont.systemFont(ofSize: style.fontSize, weight: .semibold)
        let s = GlyphSampler.make(MorphGreeting.phrases[i].text, font: font, width: style.width, color: style.uiInk, scale: style.scale,
                                  step: max(2.2, style.fontSize / 12), image: true)
        store(key, s)
        return s
    }

    func letter(_ i: Int, style: MorphStyle) -> MorphShape {
        let key = "l\(i)-\(style.hashValue)"
        if let s = shapes[key] { return s }
        let font = UIFont.systemFont(ofSize: style.fontSize * 4.2, weight: .bold)
        let s = GlyphSampler.make(MorphGreeting.phrases[i].letter, font: font, width: style.width, color: style.uiInk, scale: 1,
                                  step: max(3, style.fontSize / 8), image: false)
        store(key, s)
        return s
    }

    private func store(_ key: String, _ s: MorphShape) {
        if shapes.count > 60 { shapes.removeAll() }
        shapes[key] = s
    }
}

/// Renders text with TextKit (so every script shapes correctly) and samples dots where the ink is.
@MainActor
enum GlyphSampler {
    static func make(_ text: String, font: UIFont, width: CGFloat, color: UIColor, scale: CGFloat, step: CGFloat, image wantImage: Bool) -> MorphShape {
        let para = NSMutableParagraphStyle()
        para.alignment = .center
        para.lineBreakMode = .byWordWrapping
        let attributed = NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: para])
        let white = NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: UIColor.white, .paragraphStyle: para])
        let bounds = attributed.boundingRect(with: CGSize(width: width, height: .greatestFiniteMagnitude), options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
        let size = CGSize(width: width, height: ceil(bounds.height) + 8)
        let drawRect = CGRect(x: 0, y: 4, width: width, height: size.height - 4)

        var image: UIImage?
        if wantImage {
            let format = UIGraphicsImageRendererFormat()
            format.scale = scale
            format.opaque = false
            image = UIGraphicsImageRenderer(size: size, format: format).image { _ in
                attributed.draw(with: drawRect, options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
            }
        }
        // Coverage mask at 1x: white ink on black.
        let maskFormat = UIGraphicsImageRendererFormat()
        maskFormat.scale = 1
        maskFormat.opaque = true
        let mask = UIGraphicsImageRenderer(size: size, format: maskFormat).image { ctx in
            UIColor.black.setFill()
            ctx.fill(CGRect(origin: .zero, size: size))
            white.draw(with: drawRect, options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
        }
        let points = sample(mask, size: size, step: step)
        return MorphShape(size: size, image: image, points: points, step: step)
    }

    private static func sample(_ image: UIImage, size: CGSize, step: CGFloat) -> [CGPoint] {
        guard let cg = image.cgImage else { return [] }
        let w = Int(size.width), h = Int(size.height)
        guard w > 0, h > 0,
              let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
        else { return [] }
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        guard let data = ctx.data else { return [] }
        let bpr = ctx.bytesPerRow
        let bytes = data.bindMemory(to: UInt8.self, capacity: bpr * h)
        var pts: [CGPoint] = []
        var y: CGFloat = step / 2
        var row = 0
        while y < CGFloat(h) {
            // offset every other row: a softer, less gridded dot pattern
            var x: CGFloat = step / 2 + (row % 2 == 0 ? 0 : step / 2)
            while x < CGFloat(w) {
                if bytes[Int(y) * bpr + Int(x)] > 110 { pts.append(CGPoint(x: x, y: y)) }
                x += step
            }
            y += step
            row += 1
        }
        guard !pts.isEmpty else { return [] }
        let cx = size.width / 2, cy = size.height / 2
        return pts.map { CGPoint(x: $0.x - cx, y: $0.y - cy) }.sorted { atan2($0.y, $0.x) < atan2($1.y, $1.x) }
    }
}

/// One frame of the morph, worked out from the time alone (no state carried between frames).
struct MorphFrame {
    var text: MorphShape?
    var textAlpha: Double = 0
    var points: [CGPoint] = []
    var dotAlpha: Double = 0
    var radius: CGFloat = 1
    var glow: Double = 0
    var shadow: Double = 0

    static let maxDots = 1100

    static func at(t: TimeInterval, a: MorphShape, bridge: MorphShape, b: MorphShape) -> MorphFrame {
        var f = MorphFrame()
        let hold = MorphGreeting.hold, morph = MorphGreeting.morph
        if t < hold - 0.25 {
            f.text = a
            f.textAlpha = 1
            return f
        }
        if t < hold {
            // the sentence turns into dots in place
            let x = (t - (hold - 0.25)) / 0.25
            f.text = a
            f.textAlpha = 1 - x
            f.dotAlpha = x
            f.points = positions(from: a, to: bridge, progress: 0)
            f.radius = a.step * 0.42
            return f
        }
        let u = min(1, (t - hold) / morph)
        if u < 0.45 {
            let p = u / 0.45
            f.points = positions(from: a, to: bridge, progress: p)
            f.dotAlpha = 1
            f.radius = lerp(a.step * 0.42, bridge.step * 0.46, ease(p))
            f.glow = ease(p)
            f.shadow = ease(p)
        } else if u < 0.55 {
            f.points = positions(from: a, to: bridge, progress: 1)
            f.dotAlpha = 1
            f.radius = bridge.step * 0.46
            f.glow = 1
            f.shadow = 1
        } else {
            let p = (u - 0.55) / 0.45
            f.points = positions(from: bridge, to: b, progress: p)
            f.dotAlpha = 1
            f.radius = lerp(bridge.step * 0.46, b.step * 0.42, ease(p))
            f.glow = 1 - ease(p)
            f.shadow = 1 - ease(p)
            if p > 0.82 {
                // the dots settle back into crisp text
                let x = (p - 0.82) / 0.18
                f.text = b
                f.textAlpha = x
                f.dotAlpha = 1 - x
            }
        }
        return f
    }

    /// Each dot travels from its angle-matched place in one shape to the other, with its own small delay and a
    /// slight curve, so the crowd gathers and spreads rather than marching in step.
    static func positions(from: MorphShape, to: MorphShape, progress: Double) -> [CGPoint] {
        let count = min(maxDots, max(from.points.count, to.points.count))
        guard count > 0, !from.points.isEmpty, !to.points.isEmpty else { return from.points.isEmpty ? to.points : from.points }
        var out = [CGPoint](repeating: .zero, count: count)
        let spread = 0.3
        for i in 0..<count {
            let pa = from.points[i * from.points.count / count]
            let pb = to.points[i * to.points.count / count]
            let h = hash01(i)
            let local = min(1, max(0, (progress - h * spread) / (1 - spread)))
            let e = ease(local)
            let dx = pb.x - pa.x, dy = pb.y - pa.y
            let bend = CGFloat(sin(.pi * e) * (h - 0.5) * 0.35)
            out[i] = CGPoint(x: pa.x + dx * e - dy * bend, y: pa.y + dy * e + dx * bend)
        }
        return out
    }

    static func ease(_ x: Double) -> Double { x < 0.5 ? 4 * x * x * x : 1 - pow(-2 * x + 2, 3) / 2 }
    static func lerp(_ a: CGFloat, _ b: CGFloat, _ t: Double) -> CGFloat { a + (b - a) * CGFloat(t) }
    static func hash01(_ i: Int) -> Double {
        var x = UInt64(truncatingIfNeeded: i) &* 0x9E37_79B9_7F4A_7C15
        x ^= x >> 31
        x &*= 0xBF58_476D_1CE4_E5B9
        x ^= x >> 29
        return Double(x % 10_000) / 10_000
    }
}

extension DynamicTypeSize {
    var uiCategory: UIContentSizeCategory {
        switch self {
        case .xSmall: .extraSmall
        case .small: .small
        case .medium: .medium
        case .large: .large
        case .xLarge: .extraLarge
        case .xxLarge: .extraExtraLarge
        case .xxxLarge: .extraExtraExtraLarge
        case .accessibility1: .accessibilityMedium
        case .accessibility2: .accessibilityLarge
        case .accessibility3: .accessibilityExtraLarge
        case .accessibility4: .accessibilityExtraExtraLarge
        case .accessibility5: .accessibilityExtraExtraExtraLarge
        @unknown default: .large
        }
    }
}
