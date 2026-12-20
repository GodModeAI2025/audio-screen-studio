import AppKit
import SwiftUI

struct PrompterView: View {
    @Bindable var model: StudioModel
    var body: some View {
        VStack(spacing: 12) {
            HStack {
                Label("Nur für dich", systemImage: "eye.slash.fill").fontWeight(.medium)
                Spacer()
                Button("Skript bearbeiten") {
                    model.area = .planner
                    model.scrolling = false
                }.disabled(!model.flags.contains("planner"))
                Button("Schließen", systemImage: "xmark") {
                    model.promptActive = false
                    model.scrolling = false
                }.labelStyle(.iconOnly)
            }
            if model.prompt.script.isEmpty {
                ContentUnavailableView(
                    "Noch kein Skript", systemImage: "text.alignleft",
                    description: Text("Schreibe im Ablauf die ersten Zeilen."))
            } else {
                ScrollScript(
                    text: model.prompt.script, speed: model.prompt.speed, position: model.promptRevision,
                    active: $model.scrolling)
                HStack {
                    Button(
                        model.scrolling ? "Pause" : "Lesen",
                        systemImage: model.scrolling ? "pause.fill" : "play.fill"
                    ) { model.scrolling.toggle() }
                    Button("Zum Anfang", systemImage: "backward.end.fill") {
                        model.scrolling = false
                        model.promptRevision += 1
                    }.labelStyle(.iconOnly)
                    Slider(value: $model.prompt.speed, in: 10...110, step: 2) { Text("Tempo") }
                    Text("\(Int(model.prompt.speed)) pt/s").font(.caption.monospacedDigit())
                }
            }
        }
        .padding(22).foregroundStyle(.white).environment(\.colorScheme, .dark)
        .background(.black.opacity(model.online ? 0.96 : 0.82), in: .rect(cornerRadius: 20))
    }
}
struct ScrollScript: NSViewRepresentable {
    let text: String, speed: Double, position: Int
    @Binding var active: Bool
    @MainActor final class Coordinator {
        weak var scroll: NSScrollView?
        var timer: Timer?
        var revision = 0, rate = 32.0, time = 0.0, amount = 0.0
        var reachedEnd: (() -> Void)?
        func set(_ live: Bool) {
            guard live else {
                timer?.invalidate()
                timer = nil
                return
            }
            guard timer == nil else { return }
            time = ProcessInfo.processInfo.systemUptime
            let t = Timer(timeInterval: 1.0 / 30, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.advance() }
            }
            timer = t
            RunLoop.main.add(t, forMode: .common)
        }
        func advance() {
            guard let scroll, let doc = scroll.documentView else {
                set(false)
                return
            }
            let now = ProcessInfo.processInfo.systemUptime
            amount += min(0.1, now - time) * rate
            time = now
            let n = floor(amount)
            amount -= n
            let top = scroll.contentView.bounds.origin.y
            let target = max(0, min(top + n, doc.bounds.height - scroll.contentView.bounds.height))
            scroll.contentView.scroll(to: NSPoint(x: 0, y: target))
            scroll.reflectScrolledClipView(scroll.contentView)
            if target >= doc.bounds.height - scroll.contentView.bounds.height - 0.1 {
                set(false)
                reachedEnd?()
            }
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeNSView(context: Context) -> NSScrollView {
        let scroll = NSTextView.scrollableTextView()
        scroll.drawsBackground = false
        let view = scroll.documentView as! NSTextView
        view.isEditable = false
        view.drawsBackground = false
        view.textColor = .white
        view.textContainerInset = NSSize(width: 8, height: 14)
        view.font = .systemFont(ofSize: 30, weight: .medium)
        view.setAccessibilityLabel("Privates Skript")
        context.coordinator.scroll = scroll
        context.coordinator.reachedEnd = { active = false }
        return scroll
    }
    func updateNSView(_ scroll: NSScrollView, context: Context) {
        let coord = context.coordinator
        if let view = scroll.documentView as? NSTextView, view.string != text { view.string = text }
        if coord.revision != position {
            coord.revision = position
            scroll.contentView.scroll(to: .zero)
        }
        coord.rate = speed
        coord.set(active)
    }
    static func dismantleNSView(_ nsView: NSScrollView, coordinator: Coordinator) { coordinator.set(false) }
}
