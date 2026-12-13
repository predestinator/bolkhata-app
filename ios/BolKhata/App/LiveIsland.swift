import ActivityKit
import Foundation
import UIKit

// The Dynamic Island while the home screen listens (ListeningAttributes, ios/Shared). The endpoint loop samples the
// model about 20 times a second (`islandTick`); IslandPhaser picks the phase, IslandMotion the level to draw, and
// IslandGate lets an update through at most 4 times a second and only when it changes what is drawn. Those three are
// pure and tested (BolKhataTests/LiveIslandTests.swift); LiveIsland owns the activity.

/// What the model says right now.
struct IslandInput: Equatable, Sendable {
    var holding = false
    var hearing = false
    /// A finished sentence is being read.
    var thinking = false
    /// The deal on screen is ready for "haan".
    var ready = false
    /// A save's ticket is showing.
    var saved = false
    var level: Double = 0
    var words = ""
    var amount: String?
    var name: String?
}

/// Held over hearing over the 1.5 s after a save over thinking over ready; otherwise listening.
struct IslandPhaser: Sendable {
    static let savedSeconds: TimeInterval = 1.5
    private var wasSaved = false
    private var savedUntil: Date?

    mutating func phase(_ i: IslandInput, now: Date) -> ListeningAttributes.Phase {
        if i.saved && !wasSaved { savedUntil = now.addingTimeInterval(Self.savedSeconds) }
        wasSaved = i.saved
        if let until = savedUntil, now >= until { savedUntil = nil }
        // A new sentence ends the saved beat.
        if i.holding || i.hearing { savedUntil = nil }
        if i.holding { return .held }
        if i.hearing { return .hearing }
        if savedUntil != nil { return .saved }
        if i.thinking { return .thinking }
        if i.ready { return .ready }
        return .listening
    }
}

/// The level the island draws: the microphone's while hearing or held; while thinking, a dot that rolls one bar every
/// quarter second (the level's bucket says which bar is lit); 0 otherwise.
enum IslandMotion {
    static let stepsPerSecond = 4.0

    static func level(_ phase: ListeningAttributes.Phase, mic: Double, now: Date) -> Double {
        switch phase {
        case .hearing, .held:
            return min(1, max(0, mic))
        case .thinking:
            let step = Int((now.timeIntervalSinceReferenceDate * stepsPerSecond).rounded(.down)) % IslandGate.bars
            return (Double(step) + 0.5) / Double(IslandGate.buckets)
        case .listening, .ready, .saved:
            return 0
        }
    }
}

/// At most one update per `minInterval`, and only when the phase, the amount or the name changed, or (where the level is
/// drawn) the level moved to another fifth. Compared with what was last sent, so a change held back by the interval goes
/// out on a later sample.
struct IslandGate: Sendable {
    typealias State = ListeningAttributes.ContentState
    static let minInterval: TimeInterval = 0.25
    /// The level is drawn in fifths (0.2 each); 1.0 is its own bucket.
    static let buckets = 5
    static let bars = 5
    private(set) var sent: State?
    private var sentAt: Date?

    static func bucket(_ level: Double) -> Int {
        Int((min(1, max(0, level)) * Double(buckets)).rounded(.down))
    }

    static func meaningful(from a: State, to b: State) -> Bool {
        if a.phase != b.phase || a.amount != b.amount || a.name != b.name { return true }
        switch b.phase {
        case .hearing, .held, .thinking: return bucket(a.level) != bucket(b.level)
        case .listening, .ready, .saved: return false
        }
    }

    /// The state to send now, or nil.
    mutating func offer(_ s: State, now: Date) -> State? {
        if let sent, let sentAt {
            guard now.timeIntervalSince(sentAt) >= Self.minInterval, Self.meaningful(from: sent, to: s) else { return nil }
        }
        sent = s
        sentAt = now
        return s
    }

    mutating func reset() {
        sent = nil
        sentAt = nil
    }
}

@MainActor
final class LiveIsland {
    static let shared = LiveIsland()
    static let maxWords = 80

    private var activityId: String?
    private var gate = IslandGate()
    private var phaser = IslandPhaser()
    /// Requests to ActivityKit, one after another, so updates never arrive out of order.
    private var chain: Task<Void, Never>?

    private init() {
        NotificationCenter.default.addObserver(forName: UIApplication.willTerminateNotification, object: nil, queue: nil) { _ in
            // Terminating: wait a moment for the island to close, or it stays up after the app.
            let done = DispatchSemaphore(value: 0)
            Task.detached { await LiveIsland.finish(nil); done.signal() }
            _ = done.wait(timeout: .now() + 1)
        }
    }

    /// Hands-free listening started. Silently does nothing when Live Activities are off.
    func start(shop: String) {
        guard activityId == nil else { return }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            blog("island.off", .info)
            return
        }
        gate.reset()
        phaser = IslandPhaser()
        let first = ListeningAttributes.ContentState(phase: .listening, level: 0, words: "", amount: nil, name: nil)
        // One left from a run that was killed is closed first.
        let stale = Activity<ListeningAttributes>.activities.map(\.id)
        if !stale.isEmpty { enqueue { for id in stale { await LiveIsland.finish(id) } } }
        do {
            let activity = try Activity<ListeningAttributes>.request(attributes: ListeningAttributes(shop: shop),
                                                                        content: ActivityContent(state: first, staleDate: nil), pushType: nil)
            activityId = activity.id
            _ = gate.offer(first, now: .now)
            blog("island.start", .info, ["id": activity.id, "stale": stale.count])
        } catch {
            blog("island.start_failed", .warn, ["error": error.localizedDescription])
        }
    }

    /// The model's state, sampled by the endpoint loop.
    func observe(_ i: IslandInput, now: Date = .now) {
        guard activityId != nil else { return }
        let phase = phaser.phase(i, now: now)
        update(phase: phase, level: IslandMotion.level(phase, mic: i.level, now: now), words: i.words, amount: i.amount, name: i.name,
               now: now)
    }

    /// Sends the state when the gate lets it through (at most 4 a second, only on a change that shows).
    func update(phase: ListeningAttributes.Phase, level: Double, words: String, amount: String?, name: String?, now: Date = .now) {
        guard let id = activityId else { return }
        let state = ListeningAttributes.ContentState(phase: phase, level: level, words: String(words.suffix(Self.maxWords)),
                                                     amount: amount, name: name)
        guard let out = gate.offer(state, now: now) else { return }
        enqueue { await LiveIsland.push(id, out) }
    }

    /// Hands-free listening stopped.
    func end() {
        guard let id = activityId else { return }
        activityId = nil
        gate.reset()
        enqueue { await LiveIsland.finish(id) }
        blog("island.end", .info, ["id": id])
    }

    private func enqueue(_ work: @escaping @Sendable () async -> Void) {
        let previous = chain
        chain = Task {
            await previous?.value
            await work()
        }
    }

    // The activity is looked up by id where it is used, so it never crosses from the main actor.

    nonisolated private static func push(_ id: String, _ state: ListeningAttributes.ContentState) async {
        guard let activity = Activity<ListeningAttributes>.activities.first(where: { $0.id == id }) else { return }
        await activity.update(ActivityContent(state: state, staleDate: nil))
    }

    /// Ends the activity with this id, or every one (nil).
    nonisolated static func finish(_ id: String?) async {
        for activity in Activity<ListeningAttributes>.activities where id == nil || activity.id == id {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
}

extension AppModel {
    /// Called by the endpoint loop while listening hands-free (about 20 times a second).
    func islandTick() {
        let slots = deal?.slots
        let who = slots?.who
        let amount = slots?.amount?.value.flatMap { $0 > 0 ? Money.inr($0) : nil }
        let input = IslandInput(
            holding: holding,
            hearing: hearing,
            thinking: working || sentencesInFlight > 0 || !streamPending.isEmpty,
            ready: deal?.isReady == true,
            saved: ticket != nil || printedOrderId != nil,
            level: micLevel,
            words: liveText,
            amount: amount,
            name: who?.name ?? who?.newName ?? who?.guess)
        LiveIsland.shared.observe(input)
    }
}
