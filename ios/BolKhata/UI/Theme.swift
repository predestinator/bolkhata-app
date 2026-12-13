import SwiftUI
import UIKit

/// Warm colours: Claude orange, deep orange, cream paper, warm brown ink. Credit is brick red (goods leave the
/// shop), payment is leaf green (money comes in), the same meaning as the web app's red and green.
enum Theme {
    static let orange = Color(hex: 0xD97757)
    static let deep = Color(hex: 0xC15F3C)
    static let cream = Color(hex: 0xF5F0E8)
    static let brown = Color(hex: 0x2A1E17)

    static let background = Color.dynamic(light: 0xF5F0E8, dark: 0x1E1611)
    static let surface = Color.dynamic(light: 0xFFFBF4, dark: 0x2A1E17)
    static let paper = Color.dynamic(light: 0xFFFDF8, dark: 0x352820)
    static let ink = Color.dynamic(light: 0x2A1E17, dark: 0xF5F0E8)
    static let inkSoft = Color.dynamic(light: 0x6B5646, dark: 0xC9B8A6)
    static let line = Color.dynamic(light: 0xE4D8C8, dark: 0x4A3A2E)
    static let accent = Color.dynamic(light: 0xC15F3C, dark: 0xE58B68)
    static let credit = Color.dynamic(light: 0xB23A2E, dark: 0xEC7B6C)
    static let payment = Color.dynamic(light: 0x3F7D4E, dark: 0x7CC48C)
    static let creditWash = Color.dynamic(light: 0xF6DED6, dark: 0x3B211B)
    static let paymentWash = Color.dynamic(light: 0xDDEBDD, dark: 0x1F3324)
    static let onAccent = Color(hex: 0xFFF8F0)

    /// Face colours avoid red and green, which mean credit and payment everywhere else (src/ui.js HUES).
    static let faceHues: [UInt32] = [0x3949AB, 0x8E3B8F, 0xA86B00, 0x4A5A6A, 0x7A4E2D, 0x1E6FB8, 0x6A4BC4, 0x546E7A, 0x8D5A3B, 0x283C86, 0x9C4A6B, 0x5D6B2F]
    static func faceHue(_ no: Int) -> Color { Color(hex: faceHues[abs(no) % faceHues.count]) }

    /// v9t: one corner radius for every card, strip and choice on the counter.
    static let radius: CGFloat = 16

    static func color(for kind: EntryKind) -> Color { kind == .credit ? credit : payment }
    static func wash(for kind: EntryKind) -> Color { kind == .credit ? creditWash : paymentWash }
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, opacity: opacity)
    }

    /// "#b9a7d9" from the engine's money colours.
    init(css: String) {
        let digits = css.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        self.init(hex: UInt32(digits, radix: 16) ?? 0x888888)
    }

    static func dynamic(light: UInt32, dark: UInt32) -> Color {
        Color(uiColor: UIColor { traits in
            let hex = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
        })
    }
}

/// Category pictures: the web app's Lucide names mapped to SF Symbols.
enum Symbols {
    static func category(_ lucide: String) -> String {
        switch lucide {
        case "wheat": "bag.fill"
        case "flame": "flame.fill"
        case "milk": "mug.fill"
        case "egg": "oval.portrait.fill"
        case "droplet": "drop.fill"
        case "carrot": "carrot.fill"
        case "apple": "leaf.fill"
        case "cookie": "takeoutbag.and.cup.and.straw.fill"
        case "coffee": "cup.and.saucer.fill"
        case "croissant": "birthday.cake.fill"
        case "spray-can": "bubbles.and.sparkles.fill"
        case "sparkles": "sparkles"
        case "pill": "pills.fill"
        case "smartphone": "iphone"
        case "lightbulb": "lightbulb.fill"
        case "hammer": "hammer.fill"
        case "pencil": "pencil"
        case "cigarette": "smoke.fill"
        case "fuel": "fuelpump.fill"
        case "sprout": "camera.macro"
        case "banknote": "banknote.fill"
        case "hand-coins": "indianrupeesign.circle.fill"
        default: "basket.fill"
        }
    }

    static func kind(_ kind: DealKind?) -> String {
        switch kind {
        case .credit: "basket.fill"
        case .payment: "indianrupeesign.circle.fill"
        case .register: "person.badge.plus"
        case .balance, .dues: "wallet.pass.fill"
        case .remind: "bell.fill"
        case .undo: "arrow.uturn.backward"
        case .period: "calendar"
        case .close: "storefront.fill"
        case .open: "person.crop.circle"
        case .confirm: "checkmark"
        case .cancel: "xmark"
        case .order: "fork.knife"
        case .question: "questionmark.bubble.fill"
        case nil: "waveform"
        }
    }
}

extension Lang {
    /// Extra space between lines of text in this language. Indian scripts reach well above and below the Latin line
    /// (vowel signs on top, conjuncts and vowel signs underneath), so two lines set at the system font's leading
    /// nearly touch; a few points keep them apart.
    var extraLineSpacing: CGFloat { self == .en ? 0 : 4 }
}

extension View {
    /// v9t: the one shadow every card on the counter casts.
    func cardShadow() -> some View {
        shadow(color: .black.opacity(0.12), radius: 8, y: 3)
    }
}
