import AppKit
import SwiftUI

@MainActor final class StudioDelegate: NSObject, NSApplicationDelegate {
    private var ending = false
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let model = StudioModel.current else { return .terminateNow }
        if ending { return .terminateLater }
        if model.isRecording || model.finishing || model.captureLock {
            let question = NSAlert()
            question.messageText = "Aufnahme beenden und sichern?"
            question.informativeText =
                "Die Aufnahme wird für alle beendet. Fehlende Übertragungen setzt AufnahmeStudio beim nächsten Öffnen fort."
            question.addButton(withTitle: "Weiter aufnehmen")
            question.addButton(withTitle: "Sichern und beenden")
            guard question.runModal() == .alertSecondButtonReturn else {
                NSApp.windows.first(where: { $0.canBecomeMain })?.makeKeyAndOrderFront(nil)
                return .terminateCancel
            }
        }
        guard model.preview || model.finishing || model.captureLock || model.busy || !model.rendering.isEmpty else {
            return .terminateNow
        }
        ending = true
        Task {
            while model.captureLock || model.busy { try? await Task.sleep(for: .milliseconds(50)) }
            if model.isRecording {
                do { try await model.stopRecording() } catch {
                    await model.finishLocal(note: "Lokaler Stopp beim Beenden. Übertragung prüfen.")
                }
            }
            while model.finishing || !model.rendering.isEmpty { try? await Task.sleep(for: .milliseconds(40)) }
            await model.leave()
            sender.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }
    func applicationWillTerminate(_ notification: Notification) { StudioModel.current?.cleanup() }
}

@main @MainActor struct AufnahmeStudioApp: App {
    @NSApplicationDelegateAdaptor(StudioDelegate.self) var delegate
    let model: StudioModel
    let control: LocalControl
    init() {
        #if DEBUG
        if CommandLine.arguments.contains("--studio-test")
            && ProcessInfo.processInfo.environment["STUDIO_TEST_ROOT"] != nil
        {
            NSApplication.shared.setActivationPolicy(.accessory)
        }
        #endif
        do {
            control = try LocalControl { try await StudioModel.command($0) }
            model = try StudioModel(journal: Journal(StudioPaths.root()))
        } catch {
            if (try? LocalChannel.ask("open"))?.hasPrefix("OK ") == true { exit(0) }
            #if DEBUG
            if CommandLine.arguments.contains("--studio-test") {
                FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
                exit(1)
            }
            #endif
            let alert = NSAlert(error: error)
            alert.messageText = "AufnahmeStudio konnte nicht starten."
            alert.informativeText = error.localizedDescription
            alert.runModal()
            exit(1)
        }
    }
    var body: some Scene {
        Window("AufnahmeStudio", id: "studio") {
            WorkspaceView(model: model)
                .onChange(of: model.prompt) {
                    do { try model.journal.save(model.scriptKey, model.prompt) } catch { model.present(error) }
                }
        }
        .defaultSize(width: 1220, height: 820)
        .commands {
            CommandGroup(replacing: .appSettings) {
                Button("Einstellungen …") { model.area = .settings }
                    .keyboardShortcut(",", modifiers: .command)
            }
            CommandMenu("Studio") {
                Button("Studio anzeigen") { model.area = .stage }.keyboardShortcut("1")
                Button("Aufnahmen anzeigen") { model.area = .library }.keyboardShortcut("2")
                Button("Ablauf anzeigen") { model.area = .planner }.keyboardShortcut("3")
                    .disabled(!model.flags.contains("planner"))
                Divider()
                Button(model.isRecording ? "Aufnahme stoppen" : "Aufnahme starten") {
                    model.control("toggle-recording")
                }
                .keyboardShortcut("r", modifiers: [.command, .shift])
                .disabled((!model.isRecording && !model.canStart) || model.finishing || model.busy)
                Button(model.muted ? "Mikrofon einschalten" : "Mikrofon stummschalten") {
                    model.control("toggle-mute")
                }
                .keyboardShortcut("m", modifiers: [.command, .shift])
                .disabled(!model.preview || model.busy || !model.sessionOpen)
                Button(model.promptActive ? "Teleprompter schließen" : "Teleprompter öffnen") {
                    model.area = .stage
                    model.promptActive.toggle()
                    model.scrolling = false
                }.keyboardShortcut("t", modifiers: [.command, .shift]).disabled(!model.sessionOpen)
            }
        }
    }
}
