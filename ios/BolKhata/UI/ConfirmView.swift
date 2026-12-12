import PhotosUI
import SwiftUI

/// "Check everything": the deal on top, and the screen below split into two huge halves, cancel and save.
/// Every field can be changed by touch alone: tap the kind to flip it, the face to pick someone, the amount to
/// build it from notes. "Haan" / "nahin" work too while the mic is open.
struct ConfirmView: View {
    @Environment(AppModel.self) private var model
    let confirmation: Confirmation
    @State private var showPad = false
    @State private var showPicker = false

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 16) {
                    switch confirmation {
                    case .entry(let d): entryCard(d)
                    case .register(let d): RegisterCard(draft: d)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 20)
                .padding(.bottom, 12)
            }
            .scrollBounceBehavior(.basedOnSize)
            // What was just heard, or what to do: always in view above the halves, never scrolled under them.
            status
                .padding(.horizontal, 18)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 64)
            halves
                .frame(height: 220)
        }
        .background(Theme.background.ignoresSafeArea())
        .sheet(isPresented: $showPad) { AmountPad().presentationDetents([.medium, .large]) }
        .sheet(isPresented: $showPicker) {
            CustomerPicker { c in
                model.updateDraft { $0.customerId = c.id; $0.newName = nil }
                showPicker = false
            }
            .presentationDetents([.medium, .large])
        }
    }

    @ViewBuilder
    private var status: some View {
        let lang = model.lang
        if model.listening == .listening {
            HStack(spacing: 10) {
                Image(systemName: "waveform").symbolEffect(.variableColor.iterative, options: .repeating)
                Text(verbatim: model.liveText.isEmpty ? model.t(.listening) : model.liveText)
                    .lineLimit(3)
                    .truncationMode(.head)
                    .lineSpacing(lang.extraLineSpacing)
                    .fixedSize(horizontal: false, vertical: true)
                    .animation(nil, value: model.liveText)
            }
            .font(.title3.weight(.semibold))
            .foregroundStyle(Theme.accent)
            .accessibilityElement(children: .combine)
        } else {
            Text(verbatim: model.t(.sayYesOrTap))
                .font(.headline)
                .foregroundStyle(Theme.inkSoft)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    // MARK: Halves

    private var halves: some View {
        HStack(spacing: 0) {
            Button {
                Task { await model.cancelPending() }
            } label: {
                VStack(spacing: 10) {
                    Image(systemName: "xmark").font(.system(size: 64, weight: .heavy))
                    Text(verbatim: model.t(.cancel)).font(.title2.weight(.bold))
                }
                .foregroundStyle(Theme.ink)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Theme.surface)
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel(Text(verbatim: model.t(.cancel)))

            Rectangle().fill(Theme.line).frame(width: 1)

            Button {
                Task { await model.confirmPending() }
            } label: {
                VStack(spacing: 10) {
                    Image(systemName: "checkmark").font(.system(size: 64, weight: .heavy))
                    Text(verbatim: model.t(.save)).font(.title2.weight(.bold))
                }
                .foregroundStyle(Theme.onAccent)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Theme.accent)
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel(Text(verbatim: model.t(.save)))
        }
        .ignoresSafeArea(edges: .bottom)
    }

    // MARK: Entry card

    @ViewBuilder
    private func entryCard(_ d: EntryDraft) -> some View {
        let lang = model.lang
        let customer = d.customerId.flatMap { model.ledger.customer(id: $0) }
        VStack(spacing: 18) {
            // which way: tap to flip
            Button {
                model.play(.tick)
                model.updateDraft { $0.type = $0.type.toggled }
            } label: {
                HStack(spacing: 14) {
                    Image(systemName: "storefront.fill")
                    Image(systemName: d.type == .credit ? "arrow.right" : "arrow.left").fontWeight(.heavy)
                    Image(systemName: d.type == .credit ? "basket.fill" : "indianrupeesign.circle.fill")
                    Text(verbatim: L10n.t(d.type == .credit ? .creditLong : .paymentLong, lang))
                }
                .font(.title2.weight(.bold))
                .foregroundStyle(Theme.color(for: d.type))
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity)
                .background(RoundedRectangle(cornerRadius: 18).fill(Theme.wash(for: d.type)))
            }
            .buttonStyle(PunchStyle())
            .accessibilityLabel(Text(verbatim: L10n.t(d.type == .credit ? .creditLong : .paymentLong, lang)))
            .accessibilityHint(Text(verbatim: L10n.t(.changeKind, lang)))

            // who: tap to pick
            Button { showPicker = true } label: {
                HStack(spacing: 16) {
                    if let customer {
                        FaceView(customer: customer, lang: lang, size: 84)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(verbatim: customer.displayName(lang)).font(.title2.weight(.bold)).foregroundStyle(Theme.ink)
                            Text(verbatim: "\(L10n.t(.balance, lang)) \(Money.inr(customer.balance))").font(.headline).foregroundStyle(Theme.inkSoft)
                        }
                    } else if let name = d.newName {
                        FaceView(name: name, no: model.ledger.nextNumber(), size: 84, ghost: true)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(verbatim: name).font(.title2.weight(.bold)).foregroundStyle(Theme.ink)
                            Text(verbatim: L10n.t(.newCustomer, lang)).font(.headline).foregroundStyle(Theme.accent)
                        }
                    } else {
                        FaceView(name: "?", no: nil, size: 84, ghost: true)
                        Text(verbatim: L10n.t(.pickCustomer, lang)).font(.title2.weight(.bold)).foregroundStyle(Theme.inkSoft)
                    }
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right").foregroundStyle(Theme.inkSoft)
                }
                .padding(14)
                .background(RoundedRectangle(cornerRadius: 18).fill(Theme.paper))
            }
            .buttonStyle(PunchStyle())
            .accessibilityLabel(Text(verbatim: customer?.displayName(lang) ?? d.newName ?? L10n.t(.pickCustomer, lang)))
            .accessibilityHint(Text(verbatim: L10n.t(.changeCustomer, lang)))

            // how much: tap to build from notes
            Button { showPad = true } label: {
                VStack(spacing: 10) {
                    Text(verbatim: d.amount.map(Money.inr) ?? "₹ ?")
                        .font(.system(size: 52, weight: .heavy, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(d.amount == nil ? Theme.inkSoft : Theme.color(for: d.type))
                        .minimumScaleFactor(0.5)
                        .lineLimit(1)
                    if let a = d.amount, a > 0 { CashView(split: model.engine.split(a)) }
                }
                .padding(16)
                .frame(maxWidth: .infinity)
                .background(RoundedRectangle(cornerRadius: 18).fill(Theme.paper))
            }
            .buttonStyle(PunchStyle())
            .accessibilityLabel(Text(verbatim: "\(L10n.t(.amount, lang)) \(d.amount.map(Money.inr) ?? "?")"))
            .accessibilityHint(Text(verbatim: L10n.t(.changeAmount, lang)))

            // what
            if !d.note.isEmpty || !d.items.isEmpty {
                HStack(spacing: 12) {
                    CategoryBadge(category: model.engine.category(d.cat), size: 40)
                    Text(verbatim: d.note).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink)
                    Spacer(minLength: 0)
                }
                .padding(14)
                .background(RoundedRectangle(cornerRadius: 18).fill(Theme.paper))
                .accessibilityElement(children: .combine)
            }
        }
    }
}

/// New customer: face (photo optional), name, number they will get, phone, reminder language.
private struct RegisterCard: View {
    @Environment(AppModel.self) private var model
    let draft: RegisterDraft
    @State private var photoItem: PhotosPickerItem?
    @State private var showCamera = false

    var body: some View {
        let lang = model.lang
        let no = model.ledger.nextNumber()
        VStack(spacing: 16) {
            Text(verbatim: L10n.t(.newCustomer, lang)).font(.title2.weight(.bold)).foregroundStyle(Theme.accent)
            Menu {
                if CameraPicker.isAvailable { Button { showCamera = true } label: { Label(L10n.t(.camera, lang), systemImage: "camera") } }
                PhotosPicker(selection: $photoItem, matching: .images) { Label(L10n.t(.library, lang), systemImage: "photo") }
            } label: {
                ZStack(alignment: .bottomLeading) {
                    FaceView(name: draft.nameDev ?? (draft.name.isEmpty ? "+" : draft.name), no: no, photo: draft.photo, photoKey: "draft-\(draft.photo?.count ?? 0)", size: 120, ghost: draft.photo == nil && draft.name.isEmpty)
                    Image(systemName: "camera.fill").font(.headline).foregroundStyle(Theme.onAccent).padding(8).background(Circle().fill(Theme.accent))
                }
            }
            .accessibilityLabel(Text(verbatim: L10n.t(.photo, lang)))
            Text(verbatim: String(format: L10n.t(.willGetNumber, lang), no.map(String.init) ?? "-"))
                .font(.title3.weight(.bold)).foregroundStyle(Theme.ink)
            VStack(spacing: 10) {
                LabeledField(label: L10n.t(.name, lang), text: Binding(
                    get: { draft.nameDev ?? draft.name },
                    set: { v in
                        model.updateRegister { d in
                            if model.engine.hasDevanagari(v) { d.nameDev = v; d.name = model.engine.latinName(v) } else { d.name = v; d.nameDev = nil }
                        }
                    }))
                LabeledField(label: L10n.t(.phone, lang), text: Binding(get: { draft.phone }, set: { v in model.updateRegister { $0.phone = v } }), keyboard: .phonePad)
                Picker(L10n.t(.replyLanguage, lang), selection: Binding(get: { draft.lang }, set: { v in model.updateRegister { $0.lang = v } })) {
                    ForEach(Lang.allCases) { Text(verbatim: $0.nativeName).tag($0) }
                }
                .pickerStyle(.menu)
            }
            .padding(14)
            .background(RoundedRectangle(cornerRadius: 18).fill(Theme.paper))
        }
        .onChange(of: photoItem) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let jpeg = Photo.faceJPEG(from: data) {
                    model.updateRegister { $0.photo = jpeg }
                }
            }
        }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker(onImage: { image in
                if let jpeg = Photo.faceJPEG(from: image) { model.updateRegister { $0.photo = jpeg } }
            }, onDone: { showCamera = false })
            .ignoresSafeArea()
        }
    }
}

struct LabeledField: View {
    var label: String
    @Binding var text: String
    var keyboard: UIKeyboardType = .default

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: label).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.inkSoft)
            TextField(text: $text) { Text(verbatim: label) }
                .font(.title3)
                .keyboardType(keyboard)
                .textInputAutocapitalization(.words)
                .autocorrectionDisabled()
                .padding(12)
                .background(RoundedRectangle(cornerRadius: 12).fill(Theme.background))
        }
    }
}

/// Build an amount by tapping notes and coins; tap a note in the tray to take it back.
struct AmountPad: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    private var amount: Double {
        if case .entry(let d) = model.confirmation { return d.amount ?? 0 }
        return 0
    }

    var body: some View {
        let lang = model.lang
        VStack(spacing: 16) {
            Text(verbatim: Money.inr(amount))
                .font(.system(size: 48, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(Theme.ink)
                .padding(.top, 20)
            // the tray: what has been added
            let split = model.engine.split(amount)
            FlowLayout(spacing: 8) {
                ForEach(split.stacks) { s in
                    Button {
                        model.play(.tick)
                        model.updateDraft { $0.amount = max(0, ($0.amount ?? 0) - Double(s.v)) }
                    } label: { MoneyPiece(stack: s, scale: 1.1) }
                    .buttonStyle(PunchStyle())
                    .accessibilityLabel(Text(verbatim: "− ₹\(s.v)"))
                }
            }
            .frame(minHeight: 50)
            Text(verbatim: L10n.t(.tapNotes, lang)).font(.headline).foregroundStyle(Theme.inkSoft)
            // the pad: one of each
            FlowLayout(spacing: 10) {
                ForEach(model.engine.denominations, id: \.v) { d in
                    Button {
                        model.play(.tick)
                        model.updateDraft { $0.amount = ($0.amount ?? 0) + Double(d.v) }
                    } label: { MoneyPiece(stack: CashStack(v: d.v, kind: d.kind, mm: d.mm, fill: d.fill, ink: d.ink, n: 1), scale: 1.25, showCount: false) }
                    .buttonStyle(PunchStyle())
                    .accessibilityLabel(Text(verbatim: "+ ₹\(d.v)"))
                }
            }
            HStack(spacing: 12) {
                Button {
                    model.play(.no)
                    model.updateDraft { $0.amount = nil }
                } label: {
                    Label(L10n.t(.clearAmount, lang), systemImage: "delete.left").frame(maxWidth: .infinity).padding(.vertical, 14)
                }
                .buttonStyle(.bordered)
                Button {
                    dismiss()
                    Task { if case .entry(let d) = model.confirmation { await model.review(d, model.lang) } }
                } label: {
                    Label(L10n.t(.done, lang), systemImage: "checkmark").frame(maxWidth: .infinity).padding(.vertical, 14)
                }
                .buttonStyle(.borderedProminent)
                .tint(Theme.accent)
            }
            .font(.headline)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 18)
        .background(Theme.background.ignoresSafeArea())
    }
}

/// Faces with numbers, biggest dues first, for people who can't read names.
struct CustomerPicker: View {
    @Environment(AppModel.self) private var model
    var onPick: (Customer) -> Void

    var body: some View {
        let lang = model.lang
        let list = model.ledger.customers().sorted { ($0.balance, -$0.no) > ($1.balance, -$1.no) }
        ScrollView {
            Text(verbatim: L10n.t(.pickCustomer, lang)).font(.title2.weight(.bold)).foregroundStyle(Theme.ink).padding(.top, 20)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 92), spacing: 14)], spacing: 18) {
                ForEach(list, id: \.id) { c in
                    Button { model.play(.tick); onPick(c) } label: {
                        VStack(spacing: 6) {
                            FaceView(customer: c, lang: lang, size: 72)
                            Text(verbatim: c.firstName(lang)).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                        }
                    }
                    .buttonStyle(PunchStyle())
                    .accessibilityLabel(Text(verbatim: "\(c.displayName(lang)), \(L10n.t(.number, lang)) \(c.no)"))
                }
            }
            .padding(18)
        }
        .background(Theme.background.ignoresSafeArea())
    }
}
