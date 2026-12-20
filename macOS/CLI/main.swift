import AppKit
import Foundation

let commands = ["status", "open", "mute", "unmute", "toggle-mute", "start", "stop", "toggle-recording"]
let args = Array(CommandLine.arguments.dropFirst())
if args == ["--help"] || args.isEmpty {
    print("riverside " + commands.joined(separator: " | ") + " | join <Einladungslink>")
    exit(0)
}
do {
    if args.count == 2, args[0] == "join", let url = URL(string: args[1]) {
        _ = try Invite(url)
        let binary = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
        let bundle = binary.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        try checkStudio(bundle.pathExtension == "app", "Mitgeliefertes CLI in AufnahmeStudio.app verwenden.")
        let sem = DispatchSemaphore(value: 0)
        var success = false
        NSWorkspace.shared.open([url], withApplicationAt: bundle, configuration: .init()) { app, _ in
            success = app != nil
            sem.signal()
        }
        while sem.wait(timeout: .now()) != .success { RunLoop.current.run(until: Date().addingTimeInterval(0.01)) }
        try checkStudio(success, "Einladung konnte nicht geöffnet werden.")
        print("OK Einladung geöffnet. Vorschau und Aufnahme bleiben ausgeschaltet.")
    } else {
        try checkStudio(args.count == 1 && commands.contains(args[0]), "Unbekannter Befehl. Hilfe mit --help.")
        if args[0] == "open", (try? LocalChannel.ask("status")) == nil {
            let bundle = URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath()
                .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            if bundle.pathExtension == "app" { NSWorkspace.shared.open(bundle) }
            for _ in 0..<100 {
                if (try? LocalChannel.ask("status")) != nil { break }
                Thread.sleep(forTimeInterval: 0.03)
            }
        }
        let response = try LocalChannel.ask(args[0])
        print(response)
        if !response.hasPrefix("OK ") { exit(1) }
    }
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(2)
}
