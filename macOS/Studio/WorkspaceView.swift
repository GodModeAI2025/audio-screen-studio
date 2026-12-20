import AppKit
import SwiftUI

struct WorkspaceView: View {
    @Bindable var model: StudioModel
    var body: some View {
        NavigationSplitView {
            StudioSidebar(model: model).frame(maxWidth: .infinity, maxHeight: .infinity).background(
                Color(nsColor: .windowBackgroundColor)
            ).navigationSplitViewColumnWidth(min: 170, ideal: 188, max: 232)
        } detail: {
            VStack(spacing: 0) {
                if model.isRecording && model.area != .stage {
                    HStack {
                        RecordingBadge(model: model)
                        Spacer()
                        Button("Zum Studio") { model.area = .stage }
                        Button("Stoppen") { model.control("stop") }
                    }.padding(12)
                    Divider()
                }
                if !model.lastFailure.isEmpty {
                    HStack {
                        Label(model.lastFailure, systemImage: "exclamationmark.triangle")
                            .textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                        Button("Schließen", systemImage: "xmark") { model.lastFailure = "" }
                            .labelStyle(.iconOnly).buttonStyle(.borderless)
                    }.padding(12).background(Color.orange.opacity(0.13)).accessibilityElement(children: .contain)
                    Divider()
                }
                ZStack {
                    GeometryReader { proxy in
                        Stage(model: model).frame(width: proxy.size.width, height: proxy.size.height)
                    }.opacity(model.area == .stage ? 1 : 0).allowsHitTesting(model.area == .stage).disabled(
                        model.area != .stage
                    ).accessibilityHidden(model.area != .stage)
                    switch model.area {
                    case .stage, nil: EmptyView()
                    case .library: LibraryView(model: model)
                    case .planner: PlannerView(model: model)
                    case .settings: SettingsView(model: model)
                    }
                }
            }
            .background(Color(nsColor: .windowBackgroundColor))
            .navigationTitle(model.area?.rawValue ?? "Studio")
            .toolbar {
                ToolbarItemGroup(placement: .primaryAction) {
                    if model.busy || model.finishing {
                        ProgressView().controlSize(.small).accessibilityLabel("Verarbeitung")
                    }
                    if model.area == .stage && model.sessionOpen {
                        Button(
                            model.promptActive ? "Teleprompter schließen" : "Teleprompter öffnen",
                            systemImage: "text.viewfinder"
                        ) {
                            model.promptActive.toggle()
                            model.scrolling = false
                        }.help("Private Notizen direkt über dem Kamerabild anzeigen")
                        Divider()
                    }
                    Button("Projektordner öffnen", systemImage: "folder") { model.reveal() }.help(
                        "Lokale Projektordner im Finder öffnen")
                }
            }
        }
        .frame(minWidth: 1030, minHeight: 706)
        .onAppear { model.begin() }
        .onOpenURL { url in if url.scheme != "de.godmodeai.aufnahmestudio" { model.receiveInvite(url) } }
        .sheet(isPresented: $model.showingShare) { DisplayChooser(model: model) }
        .sheet(item: $model.currentTake) { t in EditorView(model: model, take: t) }
    }
}

struct StudioSidebar: View {
    @Bindable var model: StudioModel
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Image(systemName: "waveform").font(.title2.bold())
                    .foregroundStyle(.white).frame(width: 36, height: 36)
                    .background(
                        LinearGradient(
                            colors: [.indigo, .purple], startPoint: .topLeading, endPoint: .bottomTrailing),
                        in: .rect(cornerRadius: 10))
                VStack(alignment: .leading, spacing: 2) {
                    Text("AufnahmeStudio").bold()
                    Text("Podcast & Video").font(.caption).foregroundStyle(.secondary)
                }
            }.padding(.horizontal, 15).padding(.vertical, 17)
            VStack(spacing: 4) {
                ForEach(Area.allCases) { tab in
                    let selected = model.area == tab
                    Button {
                        model.area = tab
                    } label: {
                        HStack(spacing: 9) {
                            Image(systemName: tab.icon).frame(width: 22).foregroundStyle(
                                selected ? Color.primary : Color.accentColor)
                            Text(tab.rawValue)
                            Spacer()
                        }.fontWeight(selected ? .semibold : .regular)
                            .padding(.horizontal, 10).frame(height: 35)
                            .contentShape(.rect)
                            .background(
                                selected ? Color.accentColor.opacity(0.20) : Color.clear,
                                in: .rect(cornerRadius: 10))
                    }.buttonStyle(.plain)
                        .accessibilityAddTraits(selected ? .isSelected : [])
                        .disabled(tab == .planner && !model.flags.contains("planner"))
                }
            }.padding(.horizontal, 10)
            Spacer()
            if !model.transportMessage.isEmpty {
                Label("Übertragung wartet", systemImage: "arrow.triangle.2.circlepath").font(.callout)
                    .help(model.transportMessage).padding(.horizontal, 15)
            }
            Divider()
            VStack(alignment: .leading, spacing: 6) {
                Label(
                    model.online ? (model.ready ? "Verbundenes Studio" : "Studioverbindung") : "Lokale Ablage",
                    systemImage: model.online ? "network" : "internaldrive"
                ).fontWeight(.medium)
                Text(
                    model.storageBytes > 0
                        ? ByteCountFormatter.string(fromByteCount: model.storageBytes, countStyle: .file)
                            + " verfügbar" : "Speicher prüfen"
                ).font(.caption).foregroundStyle(.secondary)
                if !model.takes.isEmpty {
                    Text("\(model.takes.count) \(model.takes.count==1 ? "Aufnahme":"Aufnahmen")").font(.caption)
                        .foregroundStyle(.secondary)
                }
            }.padding(16)
        }
    }
}

struct Stage: View {
    @Bindable var model: StudioModel
    var body: some View {
        HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(model.liveState?.title ?? model.currentStudio?.title ?? "Studio einrichten")
                            .font(.system(size: 26, weight: .bold, design: .rounded)).lineLimit(2)
                        Text(model.status).foregroundStyle(.secondary).lineLimit(2)
                    }
                    Spacer()
                    if model.isRecording { RecordingBadge(model: model) }
                    if model.sessionOpen && model.online {
                        Picker("Ansicht", selection: $model.preset.layout) {
                            ForEach(["Raster", "Fokus"], id: \.self) { Text($0) }
                        }.labelsHidden().pickerStyle(.segmented).frame(width: 132)
                            .onChange(of: model.preset.layout) { _, value in model.remote?.mode(value == "Fokus") }
                    }
                }
                Color.clear.overlay {
                    VStack(spacing: 10) {
                        PreviewTile(model: model).frame(maxWidth: .infinity, maxHeight: .infinity)
                        if let call = model.remote {
                            GuestCanvas(call: call).clipShape(.rect(cornerRadius: 18))
                                .frame(minHeight: 135, maxHeight: model.preset.layout == "Fokus" ? 166 : .infinity)
                        }
                    }
                    if model.promptActive { PrompterView(model: model) }
                }.frame(minHeight: 180, maxHeight: .infinity)
                InputMeter(monitor: model.monitor, muted: model.muted, active: model.preview)
                Controls(model: model)
                    .fixedSize(horizontal: false, vertical: true)
                    .layoutPriority(2)
                    #if DEBUG
                .onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .global)
                } action: { rect in
                    if model.testMode { model.controlBounds = rect }
                }
                    #endif
            }.padding(23)

            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 17) {
                    if !model.sessionOpen {
                        EntryView(model: model)
                        Divider()
                        Presets(model: model)
                    } else {
                        SessionView(model: model)
                    }
                }.frame(maxWidth: .infinity, alignment: .leading).padding(20)
            }.background(Color(nsColor: .controlBackgroundColor)).frame(width: 325)
        }
    }
}
struct RecordingBadge: View {
    let model: StudioModel
    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { c in
            let count = max(0, Int(c.date.timeIntervalSince1970) - Int(model.startMS / 1000))
            Label(
                String(format: "%02d:%02d:%02d", count / 3600, count / 60 % 60, count % 60),
                systemImage: "record.circle.fill"
            )
            .font(.system(.title3, design: .monospaced, weight: .semibold)).foregroundStyle(.red)
            .accessibilityLabel("Aufnahme läuft, \(count) Sekunden")
        }
    }
}
struct AudioArt: View {
    var body: some View {
        Canvas { context, size in
            let w = size.width
            let h = size.height
            for line in 0..<38 {
                var curve = Path()
                let p = CGFloat(line) / 37
                for n in 0...210 {
                    let x = CGFloat(n) / 210
                    let a = (x * 1.52 - 0.31 + p * 0.26) * 2 * CGFloat.pi
                    let b = sin((x * 0.66 + p * 0.54) * CGFloat.pi)
                    let envelope = sin(x * .pi)
                    let y = h * (0.47 + (0.14 + p * 0.09) * sin(a) * envelope + 0.13 * b + (p - 0.5) * 0.18)
                    if n == 0 {
                        curve.move(to: CGPoint(x: x * w, y: y))
                    } else {
                        curve.addLine(to: CGPoint(x: x * w, y: y))
                    }
                }
                let colors = [
                    Color(red: 0.31, green: 0.85, blue: 0.81), Color(red: 0.56, green: 0.54, blue: 1),
                    Color(red: 1, green: 0.67, blue: 0.52),
                ]
                context.opacity = 0.16 + 0.69 * p
                context.stroke(
                    curve,
                    with: .linearGradient(
                        Gradient(colors: colors), startPoint: .zero, endPoint: CGPoint(x: w, y: h / 4)),
                    lineWidth: 1.05)
            }
        }.accessibilityHidden(true)
    }
}
struct PreviewTile: View {
    let model: StudioModel
    var body: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color(red: 0.09, green: 0.11, blue: 0.20), Color(red: 0.17, green: 0.15, blue: 0.28),
                    Color(red: 0.07, green: 0.08, blue: 0.15),
                ], startPoint: .topLeading, endPoint: .bottomTrailing)
            if let image = model.monitor.displayImage ?? model.monitor.selfImage {
                Image(nsImage: image).resizable().aspectRatio(contentMode: .fit)
                    .accessibilityLabel(
                        model.recordingScreen ? "Vorschau der Bildschirmfreigabe" : "Dein Kamerabild")
            } else {
                AudioArt().frame(maxHeight: 325)
                VStack(spacing: 8) {
                    Spacer()
                    Text(
                        model.preview ? (model.muted ? "Stummgeschaltet" : "Mikrofon aktiv") : "Bild und Ton prüfen"
                    )
                    .font(.system(size: 22, weight: .semibold, design: .rounded))
                    Text(
                        model.preview
                            ? "Dein Pegel ist unter der Vorschau sichtbar."
                            : "Starte die Vorschau, wenn du bereit bist."
                    )
                    .font(.body).foregroundStyle(.white.opacity(0.84)).multilineTextAlignment(.center)
                }.padding(.bottom, 58).padding(.horizontal)
            }
            VStack {
                HStack {
                    if !model.brand.isEmpty {
                        Text(model.brand).fontWeight(.semibold).lineLimit(1).padding(9).background(
                            .black.opacity(0.62), in: .rect(cornerRadius: 7))
                    }
                    Spacer()
                    Label(
                        model.connectionLabel,
                        systemImage: model.online && model.ready ? "dot.radiowaves.left.and.right" : "lock.fill"
                    )
                    .font(.callout).padding(.horizontal, 11).padding(.vertical, 7).background(
                        .black.opacity(0.56), in: .capsule)
                }
                Spacer()
                HStack {
                    if model.preview {
                        Label(
                            model.recordingScreen
                                ? "Bildschirm" : model.displayName.isEmpty ? "Du" : model.displayName,
                            systemImage: model.muted ? "mic.slash.fill" : "mic.fill"
                        )
                        .padding(.horizontal, 10).padding(.vertical, 6).background(
                            .black.opacity(0.72), in: .capsule)
                    }
                    Spacer()
                    Text(model.preset.resolution == "audio" ? "Nur Ton" : model.preset.resolution)
                        .font(.system(.caption, design: .monospaced)).padding(6).background(
                            .black.opacity(0.5), in: .rect(cornerRadius: 5))
                }
            }.padding(14)
                .opacity(model.promptActive ? 0 : 1)
                .accessibilityHidden(model.promptActive)
        }.foregroundStyle(.white).clipShape(.rect(cornerRadius: 20))
    }
}
struct InputMeter: View {
    let monitor: Monitor
    let muted: Bool, active: Bool
    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: muted ? "mic.slash" : "mic").foregroundStyle(.secondary)
            let db = 20 * log10(max(0.0001, monitor.level))
            GeometryReader { geo in
                let level = active && !muted ? CGFloat(max(0, min(1, (db + 60) / 60))) : 0
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.secondary.opacity(0.17))
                    Capsule().fill(db >= -3 ? Color.orange : Color.teal).frame(width: level * geo.size.width)
                }
            }.frame(height: 7)
            Text(active && !muted ? "\(Int(db)) dBFS" : "– dBFS").monospacedDigit().foregroundStyle(.secondary)
                .font(.caption).frame(width: 72, alignment: .trailing)
        }.accessibilityElement(children: .combine).accessibilityLabel("Mikrofonpegel").accessibilityValue(
            muted ? "Stumm" : active ? "\(Int(20*log10(max(0.0001,monitor.level)))) Dezibel" : "Aus")
    }
}
