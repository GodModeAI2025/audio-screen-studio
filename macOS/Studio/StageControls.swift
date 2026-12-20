import ScreenCaptureKit
import SwiftUI

struct EntryView: View {
    @Bindable var model: StudioModel
    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            Text("Teilnahme").font(.headline)
            Picker("Modus", selection: $model.mode) {
                ForEach(Mode.allCases) { m in Text(m.rawValue).tag(m) }
            }.labelsHidden().pickerStyle(.segmented)
            if model.mode == .join {
                TextField("Einladungslink", text: $model.invitationText)
                    .textFieldStyle(.roundedBorder)
                if let link = model.incoming {
                    Text(link.origin).font(.callout).textSelection(.enabled)
                } else {
                    Text("Füge den vollständigen Link der Leitung ein.").font(.callout).foregroundStyle(.secondary)
                }
            } else {
                TextField("Studioname", text: $model.projectTitle).textFieldStyle(.roundedBorder)
                if model.mode == .host {
                    Text(model.origin).font(.callout).foregroundStyle(.secondary).textSelection(.enabled)
                    if model.plan?.host != true {
                        Button("Studiodienst verbinden …") { model.area = .settings }
                    }
                }
            }
            if let problem = model.invitationProblem {
                Label(problem, systemImage: "exclamationmark.triangle").fixedSize(horizontal: false, vertical: true)
            } else if let saved = model.invitedStudio {
                Label("Erneut als \(saved.name) beitreten", systemImage: "person.crop.circle.badge.checkmark")
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                TextField("Dein Name", text: $model.displayName).textFieldStyle(.roundedBorder)
            }
            Toggle(isOn: $model.accepted) {
                Text(
                    model.mode == .solo
                        ? "Ich möchte auf diesem Mac aufnehmen."
                        : "Ich stimme der Aufnahme und Übertragung an den angezeigten Dienst und die Leitung zu."
                )
                .fixedSize(horizontal: false, vertical: true)
            }.toggleStyle(.checkbox)
            if !model.rooms.isEmpty && model.mode != .join {
                Menu("Vorhandenes Studio öffnen") {
                    ForEach(model.rooms) { s in
                        Button("\(s.title) · \(s.name) · \(s.isRemote ? s.origin:"Lokal")") {
                            model.job { try await model.open(existing: s) }
                        }
                        .disabled(
                            s.isRemote != (model.mode != .solo)
                                || (s.isRemote && model.mode == .join
                                    && (model.incoming?.room != s.id || model.incoming?.origin != s.origin
                                        || s.role == "host"))
                                || (s.isRemote && model.mode == .host
                                    && (s.origin != model.origin || s.role != "host"))
                        )
                    }
                }.disabled(!model.preview || !model.accepted || model.busy)
                    .help("Wähle die passende Teilnahme, starte die Vorschau und bestätige die Aufnahme.")
            }
        }
        .controlSize(.large)
    }
}
struct Presets: View {
    @Bindable var model: StudioModel
    @State private var draft = ""
    @State private var removing: String?
    @State private var storing = false
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Geräte & Qualität").font(.headline)
                Spacer()
                Button("Geräte aktualisieren", systemImage: "arrow.clockwise") { model.refreshDevices() }
                    .labelStyle(.iconOnly).buttonStyle(.borderless).help("Geräteliste neu laden")
            }
            Menu("Gerätevorlagen") {
                Button("Podcast · nur Ton") { model.preset = Preset(resolution: "audio") }
                Button("Videogespräch · 720p") { model.preset = Preset(resolution: "720p") }
                Button("Studio · 1080p") { model.preset = Preset() }
                let names = model.presets.keys.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
                if !names.isEmpty {
                    Section("Meine Vorlagen") {
                        ForEach(names, id: \.self) { name in
                            Button(name) { if let value = model.presets[name] { model.preset = value } }
                        }
                    }
                    Menu("Vorlage entfernen …") {
                        ForEach(names, id: \.self) { name in Button(name) { removing = name } }
                    }
                }
                Divider()
                Button("Als Vorlage sichern …") {
                    draft = ""
                    storing = true
                }
            }
            .disabled(model.busy || model.preview)
            .alert("Vorlage sichern", isPresented: $storing) {
                TextField("Name", text: $draft)
                Button("Abbrechen", role: .cancel) {}
                Button("Sichern") { do { try model.savePreset(draft) } catch { model.present(error) } }
                    .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            } message: {
                Text("Speichert Geräte, Qualität, Ansicht und Studiomarke. Mithören bleibt beim Laden aus.")
            }
            .confirmationDialog(
                "Vorlage „\(removing ?? "")“ entfernen?",
                isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
                titleVisibility: .visible, presenting: removing
            ) { name in
                Button("Vorlage entfernen", role: .destructive) {
                    do { try model.removePreset(name) } catch { model.present(error) }
                }
                Button("Abbrechen", role: .cancel) {}
            }
            Group {
                Picker("Mikrofon", selection: $model.preset.mic) {
                    Text("Systemstandard").tag("")
                    ForEach(model.microphones) { d in Text(d.name).tag(d.id) }
                    if !model.preset.mic.isEmpty
                        && !model.microphones.contains(where: { $0.id == model.preset.mic })
                    {
                        Text("Getrennt").tag(model.preset.mic)
                    }
                }
                Picker("Abtastrate", selection: $model.preset.rate) {
                    Text("48 kHz").tag(48000)
                    Text("44,1 kHz").tag(44100)
                }
                Picker("Auflösung", selection: $model.preset.resolution) {
                    Text("Nur Ton").tag("audio")
                    ForEach(["720p", "1080p", "2160p"], id: \.self) { v in Text(v).tag(v) }
                }
                if model.preset.hasVideo {
                    Picker("Kamera", selection: $model.preset.camera) {
                        Text("Systemstandard").tag("")
                        ForEach(model.cameras) { d in Text(d.name).tag(d.id) }
                        if !model.preset.camera.isEmpty
                            && !model.cameras.contains(where: { $0.id == model.preset.camera })
                        {
                            Text("Getrennt").tag(model.preset.camera)
                        }
                    }
                }
                if model.mode != .solo {
                    Picker("Ansicht", selection: $model.preset.layout) {
                        Text("Raster").tag("Raster")
                        Text("Fokus").tag("Fokus")
                    }
                }
                Toggle("Mithören mit Kopfhörern", isOn: $model.preset.monitor).toggleStyle(.checkbox)
            }.disabled(model.preview || model.busy)
            if let timing = model.latencyNote {
                Label(timing, systemImage: "headphones").font(.callout).foregroundStyle(.secondary)
            }
            if model.preview {
                Text("Beende die Vorschau, um die Geräte zu ändern.").foregroundStyle(.secondary).font(.callout)
            }
            TextField("Studiomarke (optional)", text: $model.preset.branding).textFieldStyle(.roundedBorder)
                .onChange(of: model.preset.branding) { _, s in model.preset.branding = String(s.prefix(36)) }
            Text("Die Vorschau speichert deine Geräteauswahl. Mithören bleibt beim nächsten App-Start aus.").font(
                .callout
            ).foregroundStyle(.secondary)
        }.controlSize(.large)
    }
}
struct Controls: View {
    @Bindable var model: StudioModel
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 9) {
                if !model.sessionOpen {
                    if !model.preview {
                        Button("Vorschau starten", systemImage: "play.fill") {
                            model.job { try await model.previewNow() }
                        }
                        .buttonStyle(.borderedProminent).accessibilityIdentifier("prepare")
                    } else {
                        Button("Vorschau beenden") { model.job { try await model.previewNow() } }
                        Spacer()
                        Button(model.mode == .join ? "Beitreten" : "Studio öffnen", systemImage: "arrow.right") {
                            model.job { try await model.open() }
                        }
                        .buttonStyle(.borderedProminent).disabled(!model.newStudioValid || !model.accepted)
                        .accessibilityIdentifier("open")
                    }
                } else {
                    Button(
                        model.muted ? "Mikrofon einschalten" : "Stummschalten",
                        systemImage: model.muted ? "mic.slash.fill" : "mic.fill"
                    ) { model.control("toggle-mute") }
                    .labelStyle(.iconOnly).help(
                        model.muted ? "Mikrofon einschalten" : "Mikrofon für Anruf und Aufnahme stummschalten")
                    if model.flags.contains("screen") {
                        Button(
                            model.recordingScreen ? "Freigabe beenden" : "Bildschirm teilen",
                            systemImage: model.recordingScreen ? "stop.rectangle.fill" : "rectangle.on.rectangle"
                        ) {
                            model.job { try await model.chooseScreen() }
                        }.labelStyle(.iconOnly).help(
                            model.recordingScreen ? "Freigabe beenden" : "Bildschirm als eigene Spur teilen")
                    }
                    if !model.isRecording && model.liveState?.active == nil {
                        Button("Verlassen") { model.job { await model.leave() } }
                    }
                    Spacer()
                    if model.isRecording || model.liveState?.active != nil {
                        Button("Aufnahme stoppen", systemImage: "stop.fill") { model.control("stop") }
                            .buttonStyle(.borderedProminent).tint(.red).accessibilityIdentifier("stop")
                    } else if !model.accepted {
                        Button("Erneut zustimmen") { model.job { try await model.agree() } }.buttonStyle(
                            .borderedProminent)
                    } else if model.host {
                        Button("Aufnahme starten", systemImage: "record.circle") { model.control("start") }
                            .buttonStyle(.borderedProminent).tint(.red).disabled(!model.canStart)
                            .accessibilityIdentifier("record")
                    }
                }
            }.controlSize(.large).disabled(model.busy || model.finishing)
            Text(model.stepHint).font(.callout).foregroundStyle(.secondary).fixedSize(
                horizontal: false, vertical: true)
            if !model.transportMessage.isEmpty {
                Label(model.transportMessage, systemImage: "arrow.triangle.2.circlepath").font(.callout)
                    .textSelection(.enabled)
            }
        }
    }
}

struct SessionView: View {
    @Bindable var model: StudioModel
    @State private var draft = ""
    @State private var copied = false
    @State private var showBrand = false
    @State private var studioBrand = ""
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Sitzung").font(.headline)
            if model.host {
                TextField("Titel der Folge", text: $model.episodeTitle).textFieldStyle(.roundedBorder).disabled(
                    model.isRecording)
            }
            if model.canBrand {
                Button("Studiomarke ändern …", systemImage: "tag") {
                    studioBrand = model.brand
                    showBrand = true
                }.disabled(model.busy || (model.online && !model.ready))
                    .alert("Studiomarke", isPresented: $showBrand) {
                        TextField("Name oder Kürzel", text: $studioBrand)
                        Button("Abbrechen", role: .cancel) {}
                        Button("Übernehmen") {
                            let text = studioBrand
                            model.job { try await model.changeBrand(text) }
                        }.disabled(studioBrand.utf16.count > 36)
                    } message: {
                        Text(
                            "Bis zu 36 Zeichen. Die Marke ist im Studio für alle sichtbar. Leere das Feld, um sie auszublenden. Die Originalspuren bleiben unverändert."
                        )
                    }
            }
            if model.online {
                if model.host {
                    HStack {
                        Button(copied ? "Link kopiert" : "Einladung kopieren", systemImage: "link") {
                            NSPasteboard.general.clearContents()
                            copied = NSPasteboard.general.setString(model.invitation, forType: .string)
                        }.disabled(model.invitation.isEmpty)
                        Menu("Weitere Optionen", systemImage: "ellipsis.circle") {
                            Button("Link erneuern und alten Link sperren") {
                                model.job {
                                    try await model.regenerate()
                                    copied = false
                                }
                            }
                        }.labelStyle(.iconOnly).menuStyle(.borderlessButton).fixedSize()
                    }
                    if model.currentStudio?.origin.hasPrefix("http://") == true {
                        Text(
                            "Dieser lokale Dienst ist nur auf diesem Mac erreichbar. Für externe Gäste brauchst du deinen HTTPS-Dienst."
                        ).font(.callout).foregroundStyle(.secondary)
                    }
                }
                ForEach(model.liveState?.people ?? []) { p in
                    ParticipantRow(person: p, model: model)
                }
                if model.participant != nil {
                    Divider()
                    Text("Chat").font(.headline)
                    ForEach(model.liveState?.chat ?? []) { msg in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(msg.name).font(.caption.bold()).foregroundStyle(.secondary)
                            Text(msg.text).textSelection(.enabled)
                        }
                    }
                    HStack {
                        TextField("Nachricht", text: $draft).textFieldStyle(.roundedBorder).onSubmit { send() }
                        Button("Senden", systemImage: "arrow.up.circle.fill") { send() }.labelStyle(.iconOnly)
                            .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !model.ready)
                    }
                }
            }
            Divider()
            Toggle("Steuerung erlauben", isOn: $model.allowControl)
            Text("Gilt für CLI, Kurzbefehle und AppleScript bis zum Ende dieser Aufnahme.").font(.callout)
                .foregroundStyle(.secondary)
            Menu("Mikrofon wechseln") {
                Button("Systemstandard") { model.job { try await model.changeMic("") } }
                ForEach(model.microphones) { d in Button(d.name) { model.job { try await model.changeMic(d.id) } } }
            }.disabled(model.testMode || model.busy)
            if let timing = model.latencyNote {
                Label(timing, systemImage: "headphones").font(.callout).foregroundStyle(.secondary)
            }
            Button("Skript bearbeiten", systemImage: "text.alignleft") { model.area = .planner }.disabled(
                !model.flags.contains("planner"))
            if let t = model.takes.first(where: { $0.id == model.recordID }) {
                Label("\(t.total) Abschnitte lokal", systemImage: "internaldrive")
                if model.online {
                    Text("\(t.sent) bestätigt · \(t.pending) offen").font(.callout).foregroundStyle(.secondary)
                }
            }
        }
    }
    private func send() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        Task {
            do {
                try await model.send(text)
                if draft.trimmingCharacters(in: .whitespacesAndNewlines) == text { draft = "" }
            } catch { model.present(error) }
        }
    }
}
struct ParticipantRow: View {
    let person: Person, model: StudioModel
    @State private var confirmPartial = false
    private var full: Bool { (model.liveState?.people ?? []).filter { $0.admitted == 1 }.count >= 4 }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Image(
                    systemName: person.role == "host" ? "person.crop.circle.badge.checkmark" : "person.crop.circle")
                Text(person.name).bold().lineLimit(1).truncationMode(.middle).help(person.name)
                if person.role == "producer" { Text("Produktion").font(.caption) }
                Spacer()
                Text(
                    person.online != true
                        ? "Getrennt"
                        : person.admitted == 0
                            ? "Wartet"
                            : person.mediaReady != true ? "Verbindet …" : person.consent == 1 ? "Bereit" : "Offen"
                ).font(.caption)
            }
            if model.host && person.role != "host" && !model.isRecording && model.liveState?.active == nil {
                if person.admitted == 0 && full { Text("Alle vier Plätze sind belegt.").font(.callout) }
                HStack {
                    if person.admitted == 0 {
                        Menu("Einlassen") {
                            Button("Als Gast") { send("admit", "guest") }
                            Button("Als Produktion") { send("admit", "producer") }
                        }.disabled(full || person.online != true)
                            .accessibilityLabel("\(person.name) einlassen")
                    }
                    Button("Entfernen", role: .destructive) {
                        if person.pendingMedia == true { confirmPartial = true } else { send("remove", "guest") }
                    }
                    .accessibilityLabel("\(person.name) entfernen")
                    .alert("Übertragung von \(person.name) abbrechen?", isPresented: $confirmPartial) {
                        Button("Weiter übertragen", role: .cancel) {}
                        Button("Trotzdem entfernen", role: .destructive) { send("remove", "guest", partial: true) }
                    } message: {
                        Text(
                            "Nach dem Entfernen können keine weiteren Abschnitte ankommen. Bereits empfangene Teile bleiben als Teilaufnahme erhalten."
                        )
                    }
                }.disabled(model.busy || !model.ready)
            }
        }
    }
    func send(_ op: String, _ role: String, partial: Bool = false) {
        model.job { try await model.remote?.action(op, ["id": person.id, "role": role, "finishPartial": partial]) }
    }
}
struct DisplayChooser: View {
    @Bindable var model: StudioModel
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Bildschirm freigeben").font(.title2.bold())
            Text(
                "Der ausgewählte Bildschirm wird im Gespräch übertragen und während einer Aufnahme als eigene Spur gesichert. Die Fenster von AufnahmeStudio bleiben ausgeblendet. Andere Apps und Mitteilungen sind sichtbar."
            ).fixedSize(horizontal: false, vertical: true)
            ForEach(model.screenList, id: \.displayID) { screen in
                let name =
                    NSScreen.screens.first {
                        ($0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
                            == screen.displayID
                    }?.localizedName ?? "Monitor \(screen.displayID)"
                Button("\(name) · \(screen.width) × \(screen.height) teilen") {
                    model.job { try await model.beginShare(screen.displayID) }
                }
            }
            Button("Abbrechen") { model.showingShare = false }.keyboardShortcut(.cancelAction)
        }.padding(24).frame(width: 450)
    }
}
