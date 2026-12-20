import AVKit
import CryptoKit
import SwiftUI
import WebKit

private struct StudioPlayer: NSViewRepresentable {
    let player: AVPlayer?
    func makeNSView(context: Context) -> AVPlayerView {
        let view = AVPlayerView()
        view.controlsStyle = .inline
        view.player = player
        return view
    }
    func updateNSView(_ view: AVPlayerView, context: Context) { if view.player !== player { view.player = player } }
    static func dismantleNSView(_ view: AVPlayerView, coordinator: ()) {
        view.player?.pause()
        view.player = nil
    }
}

struct EditorView: View {
    let model: StudioModel, take: Take
    @Environment(\.dismiss) private var dismiss
    @State private var selected = ""
    @State private var picture = ""
    @State private var player: AVPlayer?
    @State private var duration = 0.0
    @State private var message = ""
    @State private var video = false
    @State private var result: URL?
    @State private var exporting = false
    @State private var mix: PodcastMix?
    @State private var levels = [String: Double]()
    @State private var muted = Set<String>()
    private let combined = "/mix"
    private var mixing: Bool { selected == combined }
    private var items: [TrackFile] { model.albums[take.id]?.tracks ?? [] }
    private var voices: [TrackFile] { items.filter { $0.lane == .audio } }
    private var pictures: [TrackFile] { items.filter { $0.lane == .video || $0.lane == .screen } }
    private var folder: URL? { try? model.journal.directory(take) }
    private var key: String { selected + "/" + (mixing ? picture : "") }
    private var volumes: [String: Double] {
        var all = levels
        for id in muted { all[id] = 0 }
        return all
    }
    private var source: URL? {
        guard let item = items.first(where: { $0.id == selected }) else { return nil }
        return folder?.appendingPathComponent(item.file)
    }
    private var stems: [EditorStem] {
        if let source { return [EditorStem(name: selected, url: source, delay: 0)] }
        guard let folder else { return [] }
        let first = voices.map(\.atUs).min() ?? 0
        return voices.map { t in
            EditorStem(name: t.id, url: folder.appendingPathComponent(t.file), delay: Double(t.atUs - first) / 1e6)
        }
    }
    private func name(_ item: TrackFile) -> String {
        model.albums[take.id]?.displayName(item) ?? item.name
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(take.title).font(.title2.bold()).lineLimit(1)
                Spacer()
                Button("Fertig") { dismiss() }.keyboardShortcut(.cancelAction).disabled(exporting)
            }
            HStack(spacing: 16) {
                Picker("Spur", selection: $selected) {
                    if selected.isEmpty { Text("Spur laden …").tag("") }
                    if !voices.isEmpty && items.count > 1 {
                        Text("Ganze Folge · Mischung").tag(combined)
                        Divider()
                    }
                    ForEach(items) { t in Text(name(t) + " · " + t.lane.label).tag(t.id) }
                }
                if mixing && !pictures.isEmpty {
                    Picker("Bild", selection: $picture) {
                        Text("Nur Ton · WAV").tag("")
                        ForEach(pictures) { t in Text(name(t) + " · " + t.lane.label).tag(t.id) }
                    }
                }
            }.disabled(exporting)
            HStack(spacing: 14) {
                Group {
                    if let player, duration > 0 {
                        if video {
                            StudioPlayer(player: player)
                        } else {
                            SoundPreview(
                                player: player, duration: duration, stems: stems, volumes: mixing ? volumes : [:])
                        }
                    } else if message.isEmpty {
                        ProgressView().accessibilityLabel("Spuren laden")
                    } else {
                        ContentUnavailableView("Vorschau nicht verfügbar", systemImage: "waveform.slash")
                    }
                }.frame(maxWidth: .infinity, minHeight: 236, maxHeight: .infinity).clipShape(
                    .rect(cornerRadius: 12))
                if mixing { mixer.frame(width: 232).disabled(exporting) }
            }
            if duration > 0 {
                let current = key
                EditControls(
                    seconds: duration,
                    perform: { op, start, end in try await edit(key: current, op: op, start: start, end: end) }
                )
                .frame(height: 164).id(current)
            }
            HStack {
                if let result {
                    ShareLink(item: result) { Label("Export teilen", systemImage: "square.and.arrow.up") }
                } else if let source {
                    ShareLink(item: source) { Label("Original teilen", systemImage: "square.and.arrow.up") }
                }
                Text(message).foregroundStyle(.secondary).textSelection(.enabled).lineLimit(3)
                    .accessibilityAddTraits(.updatesFrequently)
                Spacer()
                if let result {
                    Button("Im Finder zeigen") { NSWorkspace.shared.activateFileViewerSelecting([result]) }
                }
            }.frame(minHeight: 33)
        }.frame(width: 724, height: 590).padding(22)
            .onAppear { selected = voices.count > 1 ? combined : voices.first?.id ?? items.first?.id ?? "" }
            .task(id: key) { await load() }
            .onChange(of: volumes) {
                #if DEBUG
                if model.testMode { model.mixerVolumes = volumes }
                #endif
                if let mix, let item = player?.currentItem { mix.update(item, volumes: volumes) }
                if result != nil {
                    result = nil
                    message = "Pegel geändert. Exportiere die Mischung erneut."
                }
            }
            .onDisappear { player?.pause() }
            .interactiveDismissDisabled(exporting)
    }

    private var mixer: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Pegel").font(.headline)
                Spacer()
                Button("Zurücksetzen") {
                    muted = []
                    levels = [:]
                }
                .disabled(muted.isEmpty && levels.values.allSatisfy { $0 == 1 })
                #if DEBUG
                .onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .global)
                } action: { rect in
                    if model.testMode { model.mixerFrames["reset"] = rect }
                }
                #endif
            }
            ForEach(voices) { voice in
                let id = voice.id
                let silent = muted.contains(id)
                let value = Binding<Double>(get: { levels[id] ?? 1 }, set: { levels[id] = $0 })
                let who = name(voice)
                VStack(spacing: 3) {
                    HStack {
                        let color = SoundPreview.colors[
                            (voices.firstIndex(of: voice) ?? 0) % SoundPreview.colors.count]
                        Circle().fill(color).frame(width: 9, height: 9)
                            .overlay(Circle().strokeBorder(.primary.opacity(0.2)))
                            .accessibilityHidden(true)
                        Text(who).lineLimit(1).truncationMode(.middle).help(who)
                        Spacer()
                        Text(
                            silent ? "Stumm" : value.wrappedValue.formatted(.percent.precision(.fractionLength(0)))
                        ).monospacedDigit().foregroundStyle(.secondary)
                    }
                    HStack {
                        Button {
                            if silent { muted.remove(id) } else { muted.insert(id) }
                        } label: {
                            Image(systemName: silent ? "speaker.slash.fill" : "speaker.wave.2.fill").frame(
                                width: 24, height: 19)
                        }.accessibilityLabel(who + (silent ? " einschalten" : " stummschalten")).help(
                            silent ? "Stimme einschalten" : "Stummschalten"
                        )
                        #if DEBUG
                        .onGeometryChange(for: CGRect.self) {
                            $0.frame(in: .global)
                        } action: { rect in
                            if model.testMode { model.mixerFrames["mute-" + who] = rect }
                        }
                        #endif
                        Slider(value: value, in: 0...1, step: 0.01).disabled(silent).accessibilityLabel(
                            "Lautstärke von " + who
                        )
                        #if DEBUG
                        .onGeometryChange(for: CGRect.self) {
                            $0.frame(in: .global)
                        } action: { rect in
                            if model.testMode { model.mixerFrames["gain-" + who] = rect }
                        }
                        #endif
                    }
                }
            }
            Spacer(minLength: 0)
        }.padding(12).background(.quaternary.opacity(0.5), in: .rect(cornerRadius: 12))
    }

    private func load() async {
        player?.pause()
        duration = 0
        message = ""
        result = nil
        mix = nil
        player = nil
        video = false
        do {
            if mixing, let folder {
                let chosen = pictures.first { $0.id == picture }
                let current = try await PodcastMix.prepare(voices, picture: chosen, folder: folder)
                try Task.checkCancellation()
                let item = current.playerItem(volumes: volumes)
                player = AVPlayer(playerItem: item)
                mix = current
                duration = current.duration
                video = current.hasImage
                if let times = current.pictureRange {
                    let a = times.start.seconds.formatted(.number.precision(.fractionLength(2)))
                    let b = times.end.seconds.formatted(.number.precision(.fractionLength(2)))
                    message = "Film als MOV · Bild von \(a) bis \(b) s. Die Stimmen bleiben synchron."
                } else {
                    message = "Mischung als WAV · 48 kHz, Mono. Die Einzelspuren bleiben erhalten."
                }
                return
            }
            guard let source else { return }
            let asset = AVURLAsset(url: source)
            let seconds = try await asset.load(.duration).seconds
            let visuals = try await asset.loadTracks(withMediaType: .video)
            let playable = try await asset.load(.isPlayable)
            try Task.checkCancellation()
            try checkStudio(
                playable && seconds.isFinite && seconds > 0, "Diese Spur lässt sich nur im Original öffnen.")
            video = !visuals.isEmpty
            player = AVPlayer(playerItem: AVPlayerItem(asset: asset))
            duration = seconds
            message =
                video
                ? "Schnitt als MOV. Das Original bleibt erhalten."
                : "Schnitt als WAV. Das Original bleibt erhalten."
        } catch {
            if Task.isCancelled { return }
            player = nil
            message =
                mixing
                ? error.localizedDescription
                : "Dieses Medienformat lässt sich auf diesem Mac nur im Original teilen."
        }
    }

    private func edit(key: String, op: String, start: Double, end: Double) async throws {
        guard !exporting, self.key == key, let folder, let player else { return }
        if op == "preview" {
            player.currentItem?.forwardPlaybackEndTime = VoiceFile.position(end)
            let ok = await player.seek(
                to: VoiceFile.position(start), toleranceBefore: .zero, toleranceAfter: .zero
            )
            if ok && self.key == key { player.play() }
        } else {
            player.pause()
            exporting = true
            result = nil
            message = "Export läuft …"
            defer { exporting = false }
            let title = mixing ? "Mischung · " : "Schnitt · "
            let url = folder.appendingPathComponent(title + UUID().uuidString.prefix(8) + (video ? ".mov" : ".wav"))
            do {
                if mixing, let mix {
                    try await mix.export(from: start, until: end, volumes: volumes, to: url)
                } else if let source {
                    try await MediaExport.extract(source, from: start, until: end, to: url)
                } else {
                    throw StudioError("Die Spur ist nicht mehr verfügbar.")
                }
                result = url
                message = "Gesichert · " + url.lastPathComponent
                model.pingFinder(take)
            } catch {
                message = error.localizedDescription
                throw error
            }
        }
    }
}

struct EditControls: NSViewRepresentable {
    let seconds: Double
    let perform: @MainActor (String, Double, Double) async throws -> Void
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeNSView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.userContentController.add(context.coordinator, name: "edit")
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        if let file = context.coordinator.file {
            view.loadFileURL(file, allowingReadAccessTo: file.deletingLastPathComponent())
        }
        return view
    }
    func updateNSView(_ view: WKWebView, context: Context) { context.coordinator.controls = self }
    static func dismantleNSView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.userContentController.removeScriptMessageHandler(forName: "edit")
        view.stopLoading()
        view.navigationDelegate = nil
    }
    @MainActor final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        var controls: EditControls
        let key = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0).base64url }
        let file = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Editor")?
            .standardizedFileURL
        init(_ value: EditControls) { controls = value }
        func webView(
            _ view: WKWebView, decidePolicyFor action: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            decisionHandler(
                file != nil && action.targetFrame?.isMainFrame == true
                    && action.request.url?.standardizedFileURL == file ? .allow : .cancel)
        }
        func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
            guard view.url?.standardizedFileURL == file else { return }
            view.callAsyncJavaScript(
                "configure(key,seconds)", arguments: ["key": key, "seconds": controls.seconds], in: nil, in: .page
            ) { _ in }
        }
        func userContentController(_ handler: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame, let file,
                message.frameInfo.request.url?.standardizedFileURL == file,
                let args = message.body as? [String: Any], args["session"] as? String == key,
                let action = args["action"] as? String, ["export", "preview"].contains(action),
                let start = args["start"] as? Double, let end = args["end"] as? Double,
                start >= 0, end > start, end <= controls.seconds
            else { return }
            Task { @MainActor in
                try? await controls.perform(action, start, end)
                _ = try? await message.webView?.evaluateJavaScript("done()")
            }
        }
    }
}
