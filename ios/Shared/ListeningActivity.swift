import ActivityKit
import Foundation

// The Live Activity shown in the Dynamic Island and on the Lock Screen while the home screen listens. Compiled into the
// app (which starts and updates it, App/LiveIsland.swift) and the widget extension (which draws it, BolKhataLive/).
// Live Activity views cannot run timers: every movement is a new ContentState, sent at most 4 times a second.

struct ListeningAttributes: ActivityAttributes, Sendable {
    struct ContentState: Codable, Hashable, Sendable {
        var phase: Phase
        /// The microphone's loudness, 0...1. While thinking it carries the rolling dot instead (LiveIsland).
        var level: Double
        /// The words heard so far, cut short.
        var words: String
        /// "₹1,200", formatted by the app.
        var amount: String?
        var name: String?
    }

    enum Phase: String, Codable, Hashable, Sendable {
        case listening, hearing, held, thinking, ready, saved
    }

    var shop: String
}
