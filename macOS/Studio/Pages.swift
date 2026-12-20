import AppKit
import SwiftUI
import UniformTypeIdentifiers

#if canImport(FoundationModels)
import FoundationModels
#endif

struct LibraryView: View {
    @Bindable var model: StudioModel
    @State private var dropping = false
    var studios: [Studio] { model.rooms.filter { $0.role == "host" } }
    var selected: Studio? { studios.first { $0.id == model.selectedStudio } ?? studios.first }
    var body: some View {
        VStack(spacing: 16) {
            HStack {
                Text("Aufnahmen").font(.largeTitle.bold())
                Spacer()
                if let selected {
                    Picker(
                        "Importziel", selection: Binding(get: { selected.id }, set: { model.selectedStudio = $0 })
                    ) {
                        ForEach(studios) { s in Text(s.title + " · " + String(s.id.prefix(6))).tag(s.id) }
                    }.frame(maxWidth: 310)
                    Button("Importieren", systemImage: "square.and.arrow.down") { model.selectFiles(selected) }
                        .disabled(model.busy || model.isRecording)
                }
            }
            if let selected {
                Label(
                    selected.isRemote
                        ? "Hier abgelegte Medien werden dem Studio hinzugefügt und an \(selected.origin) übertragen."
                        : "Ziehe Audio oder Video hierher, um es lokal zum Studio hinzuzufügen.",
                    systemImage: "arrow.down.doc"
                )
                .foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading).padding(14)
                .background(
                    dropping ? Color.accentColor.opacity(0.18) : Color.secondary.opacity(0.08),
                    in: .rect(cornerRadius: 12)
                )
                .overlay {
                    RoundedRectangle(cornerRadius: 12).strokeBorder(
                        Color.secondary.opacity(0.5), style: .init(lineWidth: 1, dash: [5, 5]))
                }
                .dropDestination(for: URL.self) { urls, _ in
                    guard !model.busy && !model.isRecording && urls.allSatisfy(\.isFileURL) else { return false }
                    model.job { try await model.importFiles(urls, studio: selected) }
                    return true
                } isTargeted: {
                    dropping = $0
                }
            }
            if !model.lastImport.isEmpty { Text(model.lastImport).foregroundStyle(.secondary) }
            if model.takes.isEmpty {
                ContentUnavailableView {
                    Label("Noch keine Aufnahmen", systemImage: "waveform.path")
                } description: {
                    Text("Öffne dein erstes Studio. Anschließend findest du hier die Spuren jeder Folge.")
                } actions: {
                    Button("Zum Studio") { model.area = .stage }
                }
            } else {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 14) {
                        ForEach(model.takes) { t in
                            RecordingCard(take: t, studio: model.rooms.first { $0.id == t.room }, model: model)
                        }
                    }
                }
            }
        }.padding(24)
    }
}
struct RecordingCard: View {
    let take: Take, studio: Studio?, model: StudioModel
    var status: String {
        if model.verifiedPartial.contains(take.id) { return "Teilaufnahme · verfügbare Spuren empfangen" }
        if take.kind == "asset" && !take.closed { return "Import läuft" }
        if take.kind == "asset" && take.interrupted { return "Import unvollständig" }
        if take.interrupted { return "Teilaufnahme" }
        if !take.closed { return "Aufnahme läuft" }
        if studio?.isRemote != true { return "Auf diesem Mac" }
        if model.completed.contains(take.id) { return "Alle Spuren empfangen" }
        if take.acked {
            return studio?.role == "host" ? "Eigene Spur bestätigt · Empfang prüfen" : "Übertragung bestätigt"
        }
        return "\(take.sent) von \(take.total) Abschnitten bestätigt"
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(take.title).font(.title3.bold())
                Spacer()
                Label(
                    status,
                    systemImage: (take.interrupted || model.verifiedPartial.contains(take.id))
                        ? "exclamationmark.triangle" : "internaldrive"
                )
                .font(.callout).foregroundStyle(.secondary)
            }
            HStack {
                Text(studio?.title ?? "Studio")
                Text("·")
                Text(
                    Date(timeIntervalSince1970: Double(take.start) / 1000).formatted(
                        date: .abbreviated, time: .shortened))
                Text("·")
                Text(take.id.prefix(8)).monospaced()
            }.foregroundStyle(.secondary)
            if !take.note.isEmpty { Text(take.note).textSelection(.enabled) }
            if let album = model.albums[take.id] {
                ForEach(album.tracks) { t in
                    HStack {
                        Image(
                            systemName: t.lane == .audio
                                ? "waveform" : t.lane == .screen ? "display" : t.lane == .video ? "video" : "doc")
                        Text(album.displayName(t)).lineLimit(1).truncationMode(.middle).help(album.displayName(t))
                        Text(t.lane.label).foregroundStyle(.secondary)
                        Spacer()
                        if t.durationUs > 0 {
                            Text(Duration.microseconds(t.durationUs).formatted(.time(pattern: .hourMinuteSecond)))
                                .monospacedDigit()
                        }
                        if let file = try? model.journal.directory(take).appendingPathComponent(t.file) {
                            ShareLink(item: file) { Label("Teilen", systemImage: "square.and.arrow.up") }
                                .accessibilityLabel("\(album.displayName(t)) · \(t.lane.label) teilen")
                            Image(systemName: "hand.draw").help("Datei in den Finder ziehen").draggable(file)
                        }
                    }.frame(minHeight: 28)
                }
            }
            HStack {
                if take.exported {
                    Button("Im Finder zeigen", systemImage: "folder") { model.reveal(take) }
                    Button("Im Editor öffnen", systemImage: "scissors") { model.currentTake = take }
                        .disabled(!model.mayEdit(studio))
                        .help(
                            model.mayEdit(studio)
                                ? "Ausschnitt einer Spur exportieren"
                                : "Der Editor ist für dieses Studio nicht freigegeben.")
                    Button("Originalspuren erneut sichern", systemImage: "arrow.clockwise") {
                        Task { await model.assemble(take.id) }
                    }.labelStyle(.iconOnly)
                        .help(
                            "Fehlende oder geänderte Exporte aus den gesicherten Abschnitten wiederherstellen. Vorhandene Medien bleiben erhalten."
                        )
                } else if take.closed && take.total > 0 && !(take.kind == "asset" && take.interrupted) {
                    Button("Vorhandene Spuren sichern") { Task { await model.assemble(take.id) } }
                }
                if studio?.isRemote == true && !(take.kind == "asset" && take.interrupted)
                    && !model.completed.contains(take.id) && !model.verifiedPartial.contains(take.id)
                    && (studio?.role == "host" || !take.acked)
                {
                    Button("Empfang prüfen") {
                        model.job {
                            try model.journal.resumeNow(take.room)
                            await model.syncAll()
                        }
                    }
                }
            }.disabled(model.busy || model.isRecording || model.rendering.contains(take.id))
            if model.rendering.contains(take.id) { ProgressView("Spuren zusammenfügen …").controlSize(.small) }
        }.padding(19).background(Color(nsColor: .controlBackgroundColor), in: .rect(cornerRadius: 15))
    }
}
struct SettingsView: View {
    @Bindable var model: StudioModel
    @State private var checking = false
    @State private var updateStatus = ""
    var body: some View {
        Form {
            Section("Eigener Studiodienst") {
                Text(
                    "Für Einzelaufnahmen ist kein Konto erforderlich. Für einen Anruf mit Gästen brauchst du einen eigenen Dienst. Verwende nur eine Adresse, der du vertraust."
                ).fixedSize(horizontal: false, vertical: true)
                TextField(
                    "Adresse",
                    text: Binding(
                        get: { model.origin },
                        set: {
                            model.origin = $0
                            model.changeOrigin()
                        })
                )
                .disabled(model.online || model.busy)
                SecureField(
                    "Zugangsschlüssel", text: $model.accessInput, prompt: Text("Vom Betreiber des Dienstes"))
                HStack {
                    Button("Lokal verbinden") { model.job { try await model.connectLocal() } }
                    Button("Schlüssel prüfen") {
                        model.job {
                            try await model.verifyAccount(
                                token: model.accessInput.trimmingCharacters(in: .whitespacesAndNewlines))
                        }
                    }
                    .disabled(model.accessInput.isEmpty)
                    Button("Mit SSO anmelden …") {
                        model.job {
                            let service = try Service(model.origin)
                            let token = try await model.signIn.login(service)
                            try checkStudio(
                                service.origin == (try Service.validate(model.origin)),
                                "Die Studioadresse hat sich geändert.")
                            try await model.verifyAccount(token: token)
                        }
                    }
                    if model.plan != nil { Button("Abmelden") { model.job { try await model.logout() } } }
                }.disabled(model.online || model.busy)
                if let plan = model.plan {
                    LabeledContent("Freigabe", value: plan.plan)
                    Button("Zum Studio") {
                        model.mode = .host
                        model.area = .stage
                    }.disabled(!plan.host)
                }
                Text(
                    "Der Schlüssel und Studiozugänge liegen im macOS-Schlüsselbund. Eine Abmeldung sperrt das Anlegen neuer Räume. Für ausstehende Medien bleiben die einzelnen Raumzugänge erhalten."
                ).font(.callout).foregroundStyle(.secondary)
            }
            Section("Speicher und Finder") {
                LabeledContent("Ablage", value: model.journal.projects.path).textSelection(.enabled)
                Button("Projektordner öffnen") { model.reveal() }
                if model.hasGroup {
                    Button("In Finder-Seitenleiste einbinden") { model.job { try await model.enableDrive() } }
                } else {
                    Text(
                        "Die Finder-Erweiterung benötigt eine signierte App mit gemeinsamer App-Gruppe. Import, Export und die lokalen Ordner sind hier direkt verfügbar."
                    ).foregroundStyle(.secondary)
                }
                Text(
                    "Halte mindestens 2 GB frei. Sichere wichtige Aufnahmen zusätzlich auf einem anderen Laufwerk."
                ).foregroundStyle(.secondary)
            }
            Section("Aktualisierungen und Lizenzen") {
                if let feed = UpdateFeed.configured {
                    Button("Signierte Aktualisierung suchen") {
                        model.job {
                            model.knownUpdate = try await feed.check()
                            updateStatus =
                                model.knownUpdate == nil
                                ? "Diese Version ist aktuell." : "Eine signierte Version ist verfügbar."
                        }
                    }
                    if let update = model.knownUpdate {
                        Button("Build \(update.build) herunterladen …") {
                            let panel = NSSavePanel()
                            panel.allowedContentTypes = [.zip]
                            panel.nameFieldStringValue = "AufnahmeStudio-\(update.build).zip"
                            if panel.runModal() == .OK, let url = panel.url {
                                model.job {
                                    try await feed.fetch(update, to: url)
                                    updateStatus = "Datei und Signatur geprüft. Öffne das Archiv im Finder."
                                }
                            }
                        }
                    }
                    Text(updateStatus)
                } else {
                    Text("Für diese Ausgabe ist kein signierter Update-Dienst hinterlegt.").foregroundStyle(
                        .secondary)
                }
                if let file = Bundle.main.url(forResource: "Lizenzen", withExtension: "txt", subdirectory: "Bridge")
                {
                    Button("Lizenzen des Medienfensters öffnen") { NSWorkspace.shared.open(file) }
                }
                Link(
                    "Quellcode und Hinweise auf GitHub",
                    destination: URL(string: "https://github.com/GodModeAI2025/audio-screen-studio")!)
            }
        }.formStyle(.grouped)
    }
}
struct PlannerView: View {
    @Bindable var model: StudioModel
    @State private var thinking = false
    var body: some View {
        VStack(alignment: .leading, spacing: 15) {
            HStack {
                Text("Ablauf").font(.largeTitle.bold())
                Spacer()
                if model.sessionOpen {
                    Button("Teleprompter anzeigen", systemImage: "text.viewfinder") {
                        model.promptActive = true
                        model.scrolling = false
                        model.area = .stage
                    }.buttonStyle(.borderedProminent)
                }
            }
            Text(
                "Die Notizen bleiben auf diesem Mac. Die Freigabe über AufnahmeStudio blendet alle eigenen Fenster aus."
            ).foregroundStyle(.secondary)
            TextField("Thema oder Arbeitstitel", text: $model.prompt.title).textFieldStyle(.roundedBorder)
                .controlSize(.large)
            HStack(alignment: .top, spacing: 16) {
                VStack(alignment: .leading) {
                    Text("Skript").font(.headline)
                    TextEditor(text: $model.prompt.script).font(.title3).padding(10).background(
                        Color(nsColor: .textBackgroundColor), in: .rect(cornerRadius: 12)
                    ).accessibilityLabel("Skript für den Teleprompter")
                    Text("\(model.prompt.script.split(whereSeparator:\.isWhitespace).count) Wörter")
                        .foregroundStyle(.secondary)
                }
                VStack(alignment: .leading, spacing: 10) {
                    Text("Gesprächsleitfaden").font(.headline)
                    TextEditor(text: $model.prompt.questions).padding(8).background(
                        Color(nsColor: .textBackgroundColor), in: .rect(cornerRadius: 12)
                    ).accessibilityLabel("Fragen und Stichwörter")
                    HStack {
                        Button("Gliederung vorschlagen") { outline() }
                        if model.flags.contains("assistant") {
                            Button("Lokale KI") { assist() }.disabled(
                                thinking || !Ideas.available || model.prompt.title.isEmpty)
                        }
                    }
                    if !Ideas.available {
                        Text(
                            "Für KI-Vorschläge muss das lokale Apple-Modell verfügbar sein. Die Gliederung funktioniert ohne KI."
                        ).font(.caption).foregroundStyle(.secondary)
                    }
                    if thinking { ProgressView().controlSize(.small) }
                    TextEditor(text: $model.prompt.ideas).padding(8).background(
                        Color(nsColor: .textBackgroundColor), in: .rect(cornerRadius: 12)
                    ).accessibilityLabel("Vorschläge")
                    Button("Ans Skript anhängen") {
                        model.prompt.script += (model.prompt.script.isEmpty ? "" : "\n\n") + model.prompt.ideas
                    }.disabled(model.prompt.ideas.isEmpty)
                }.frame(maxWidth: 320)
            }
        }.padding(24)
    }
    private func outline() {
        let topic = model.prompt.title.isEmpty ? "das Thema" : model.prompt.title
        let questions =
            model.prompt.questions.isEmpty
            ? "Was überrascht dich daran?\nKannst du ein konkretes Beispiel nennen?" : model.prompt.questions
        model.prompt.ideas =
            "Einstieg\nWarum sprechen wir heute über \(topic)?\n\nGespräch\n\(questions)\n\nAbschluss\nWelche eine Idee sollen unsere Hörerinnen und Hörer mitnehmen?"
    }
    private func assist() {
        let draft = model.prompt
        let key = model.scriptKey
        thinking = true
        Task {
            defer { thinking = false }
            do {
                let result = try await Ideas.generate(draft)
                try checkStudio(
                    model.scriptKey == key && model.prompt == draft,
                    "Du hast den Ablauf weiterbearbeitet. Dein Text wurde beibehalten.")
                model.prompt.ideas = result
            } catch { model.present(error) }
        }
    }
}
enum Ideas {
    static var available: Bool {
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *) { return SystemLanguageModel.default.isAvailable }
        #endif
        return false
    }
    static func generate(_ draft: Prompt) async throws -> String {
        #if canImport(FoundationModels)
        if #available(macOS 26.0, *), available {
            let session = LanguageModelSession(
                instructions:
                    "Du hilfst bei Podcasts. Formuliere eine kurze Einleitung und vier konkrete, offene Interviewfragen auf Deutsch. Verwende nur die Angaben im Arbeitsmaterial."
            )
            return try await session.respond(
                to: "Thema\n" + String(draft.title.prefix(250)) + "\nStichpunkte\n"
                    + String(draft.questions.prefix(2000))
            ).content
        }
        #endif
        throw StudioError("Lokales Modell nicht verfügbar.")
    }
}
