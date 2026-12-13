import Foundation
import Testing
@testable import BolKhata

// v9o: the Dynamic Island while listening. The gate sends at most 4 updates a second and only changes that show; the
// phaser picks one phase from the model; the thinking dot rolls a bar every quarter second. Results go into locals
// before #expect.

private typealias State = ListeningAttributes.ContentState

private func state(_ phase: ListeningAttributes.Phase, level: Double = 0, amount: String? = nil, name: String? = nil,
                   words: String = "") -> State {
    State(phase: phase, level: level, words: words, amount: amount, name: name)
}

struct IslandGateTests {
    let t0 = Date(timeIntervalSinceReferenceDate: 1_000_000)

    @Test func bucketsAreFifthsAndClamped() {
        let low = IslandGate.bucket(0.1)
        let below = IslandGate.bucket(0.39)
        let above = IslandGate.bucket(0.41)
        let top = IslandGate.bucket(1.0)
        let over = IslandGate.bucket(1.7)
        let under = IslandGate.bucket(-0.3)
        #expect(low == 0)
        #expect(below == 1)
        #expect(above == 2)
        #expect(top == 5)
        #expect(over == 5)
        #expect(under == 0)
    }

    @Test func firstStateGoesAtOnce() {
        var gate = IslandGate()
        let out = gate.offer(state(.listening), now: t0)
        #expect(out == state(.listening))
    }

    @Test func noMoreThanFourASecond() {
        var gate = IslandGate()
        _ = gate.offer(state(.listening), now: t0)
        let tooSoon = gate.offer(state(.hearing, level: 0.5), now: t0.addingTimeInterval(0.1))
        let onTime = gate.offer(state(.hearing, level: 0.5), now: t0.addingTimeInterval(0.25))
        #expect(tooSoon == nil)
        #expect(onTime == state(.hearing, level: 0.5))
    }

    @Test func aChangeHeldBackGoesOutOnALaterSample() {
        var gate = IslandGate()
        _ = gate.offer(state(.thinking, level: 0.1), now: t0)
        let held = gate.offer(state(.ready, amount: "₹500"), now: t0.addingTimeInterval(0.05))
        let later = gate.offer(state(.ready, amount: "₹500"), now: t0.addingTimeInterval(0.3))
        #expect(held == nil)
        #expect(later == state(.ready, amount: "₹500"))
    }

    @Test func levelCountsOnlyWhenItCrossesAFifth() {
        var gate = IslandGate()
        _ = gate.offer(state(.hearing, level: 0.41), now: t0)
        let sameFifth = gate.offer(state(.hearing, level: 0.55), now: t0.addingTimeInterval(1))
        let nextFifth = gate.offer(state(.hearing, level: 0.63), now: t0.addingTimeInterval(2))
        #expect(sameFifth == nil)
        #expect(nextFifth == state(.hearing, level: 0.63))
    }

    @Test func levelIsIgnoredWhereItIsNotDrawn() {
        var gate = IslandGate()
        _ = gate.offer(state(.listening, level: 0), now: t0)
        let calm = gate.offer(state(.listening, level: 0.9), now: t0.addingTimeInterval(1))
        _ = gate.offer(state(.ready, amount: "₹500"), now: t0.addingTimeInterval(2))
        let ready = gate.offer(state(.ready, level: 0.9, amount: "₹500"), now: t0.addingTimeInterval(3))
        #expect(calm == nil)
        #expect(ready == nil)
    }

    @Test func wordsAloneDoNotSend() {
        var gate = IslandGate()
        _ = gate.offer(state(.hearing, level: 0.3, words: "ramesh"), now: t0)
        let out = gate.offer(state(.hearing, level: 0.3, words: "ramesh ko paanch sau"), now: t0.addingTimeInterval(1))
        #expect(out == nil)
    }

    @Test func amountOrNameChangeSends() {
        var gate = IslandGate()
        _ = gate.offer(state(.hearing, level: 0.3), now: t0)
        let amount = gate.offer(state(.hearing, level: 0.3, amount: "₹500"), now: t0.addingTimeInterval(1))
        let name = gate.offer(state(.hearing, level: 0.3, amount: "₹500", name: "Ramesh"), now: t0.addingTimeInterval(2))
        #expect(amount != nil)
        #expect(name != nil)
    }

    @Test func resetSendsTheNextStateAtOnce() {
        var gate = IslandGate()
        _ = gate.offer(state(.hearing, level: 0.3), now: t0)
        gate.reset()
        let out = gate.offer(state(.hearing, level: 0.3), now: t0.addingTimeInterval(0.01))
        #expect(out == state(.hearing, level: 0.3))
    }
}

struct IslandPhaserTests {
    let t0 = Date(timeIntervalSinceReferenceDate: 1_000_000)

    @Test func priority() {
        var p = IslandPhaser()
        let held = p.phase(IslandInput(holding: true, hearing: true, thinking: true, ready: true), now: t0)
        let hearing = p.phase(IslandInput(hearing: true, thinking: true, ready: true), now: t0)
        let thinking = p.phase(IslandInput(thinking: true, ready: true), now: t0)
        let ready = p.phase(IslandInput(ready: true), now: t0)
        let listening = p.phase(IslandInput(), now: t0)
        #expect(held == .held)
        #expect(hearing == .hearing)
        #expect(thinking == .thinking)
        #expect(ready == .ready)
        #expect(listening == .listening)
    }

    @Test func savedShowsForOneAndAHalfSecondsThenListening() {
        var p = IslandPhaser()
        let start = p.phase(IslandInput(ready: true, saved: true), now: t0)
        let during = p.phase(IslandInput(saved: true), now: t0.addingTimeInterval(1.4))
        let after = p.phase(IslandInput(saved: true), now: t0.addingTimeInterval(1.5))
        #expect(start == .saved)
        #expect(during == .saved)
        #expect(after == .listening)
    }

    @Test func aNewSentenceEndsTheSavedBeat() {
        var p = IslandPhaser()
        _ = p.phase(IslandInput(saved: true), now: t0)
        let hearing = p.phase(IslandInput(hearing: true, saved: true), now: t0.addingTimeInterval(0.3))
        let back = p.phase(IslandInput(saved: true), now: t0.addingTimeInterval(0.6))
        #expect(hearing == .hearing)
        #expect(back == .listening)
    }

    @Test func theNextSaveShowsAgain() {
        var p = IslandPhaser()
        _ = p.phase(IslandInput(saved: true), now: t0)
        _ = p.phase(IslandInput(), now: t0.addingTimeInterval(3))
        let again = p.phase(IslandInput(saved: true), now: t0.addingTimeInterval(4))
        #expect(again == .saved)
    }
}

struct IslandMotionTests {
    @Test func micLevelOnlyWhereTheBarsFollowIt() {
        let now = Date(timeIntervalSinceReferenceDate: 0)
        let hearing = IslandMotion.level(.hearing, mic: 0.7, now: now)
        let held = IslandMotion.level(.held, mic: 1.4, now: now)
        let listening = IslandMotion.level(.listening, mic: 0.7, now: now)
        let ready = IslandMotion.level(.ready, mic: 0.7, now: now)
        #expect(hearing == 0.7)
        #expect(held == 1)
        #expect(listening == 0)
        #expect(ready == 0)
    }

    @Test func thinkingDotRollsOneBarEachQuarterSecond() {
        let base = 1_000_000.0
        let bars = (0..<6).map { i in
            IslandGate.bucket(IslandMotion.level(.thinking, mic: 0, now: Date(timeIntervalSinceReferenceDate: base + Double(i) * 0.25 + 0.01)))
        }
        #expect(bars == [0, 1, 2, 3, 4, 0])
    }
}
