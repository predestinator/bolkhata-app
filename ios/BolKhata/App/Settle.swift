import Foundation

// The top half runs with options from the first words (docs/CONTRACTS-v8.md) and settles without flicker: an option
// stays on screen at least 600 ms unless a better one of its kind replaces it. Time is passed in, so it is tested
// without waiting.

enum Settle {
    /// An option shown stays at least this long, unless another option of its kind takes its place.
    static let minShow: TimeInterval = 0.6
}

/// Keeps one row of the suggestion rail steady while interim words come in.
struct RailSettler: Sendable {
    private(set) var shown: [RailChip] = []
    private var since: [String: Date] = [:]

    init() {}

    /// The chips to show for the latest suggestions, and when to look again while a chip is being held.
    mutating func settle(_ fresh: [RailChip], now: Date) -> (chips: [RailChip], recheck: Date?) {
        let freshKeys = Set(fresh.map(\.key))
        let oldKeys = Set(shown.map(\.key))
        // A new option of a kind replaces the old ones of that kind at once.
        let replaced = Set(fresh.filter { !oldKeys.contains($0.key) }.map { Self.group($0.value) })
        var out = fresh
        var recheck: Date?
        for (i, chip) in shown.enumerated() where !freshKeys.contains(chip.key) {
            guard let first = since[chip.key] else { continue }
            let until = first.addingTimeInterval(Settle.minShow)
            guard now < until, !replaced.contains(Self.group(chip.value)) else { continue }
            out.insert(RailChip(value: chip.value, pinned: false), at: min(i, out.count))
            recheck = min(recheck ?? until, until)
        }
        var next: [String: Date] = [:]
        for c in out { next[c.key] = since[c.key] ?? now }
        since = next
        shown = out
        return (out, recheck)
    }

    mutating func reset() {
        shown = []
        since = [:]
    }

    /// The kind of option a chip is: a person, a thing to do, an amount, a dish.
    static func group(_ v: RailChip.Value) -> Int {
        switch v {
        case .person: 0
        case .kind: 1
        case .amount: 2
        case .dish: 3
        }
    }
}

/// One option in the understanding (the customer, the amount): another value replaces it at once; when the words stop
/// naming it, it stays until it has been shown for `Settle.minShow`.
struct Held<Value: Equatable & Sendable>: Equatable, Sendable {
    private(set) var value: Value?
    private(set) var since: Date?

    init() {}

    /// The latest reading. Returns when to look again while the old value is being held.
    @discardableResult
    mutating func update(_ new: Value?, now: Date) -> Date? {
        if let new {
            if new != value {
                value = new
                since = now
            }
            return nil
        }
        guard value != nil, let since else {
            reset()
            return nil
        }
        let until = since.addingTimeInterval(Settle.minShow)
        guard now < until else {
            reset()
            return nil
        }
        return until
    }

    mutating func reset() {
        value = nil
        since = nil
    }
}

/// The customer as read so far, kept steady by `Held`.
struct LiveWho: Equatable, Sendable {
    var customer: EngineCustomer?
    var guessName: String?
}
