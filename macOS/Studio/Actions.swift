import AppIntents
import AppKit
import Foundation

struct CommandIssue:LocalizedError,CustomLocalizedStringResourceConvertible {
    let details:String
    var errorDescription:String?{details}
    var localizedStringResource: LocalizedStringResource { "Studio meldet \(details)" }
}
extension StudioModel {
    static func command(_ name:String)async throws->String{
        guard let model=current else {throw CommandIssue(details:"Öffne zuerst ein Studio.")}
        if name=="open"{
            model.area = .stage
            NSApp.activate()
            NSApp.windows.first(where:{$0.canBecomeMain})?.makeKeyAndOrderFront(nil)
            return model.shortState
        }
        if name=="status"{return model.shortState}
        guard model.allowControl && model.sessionOpen else{throw CommandIssue(details:"Erlaube die Steuerung im geöffneten Studio.")}
        do{try await model.execute(name)}
        catch{throw CommandIssue(details:error.localizedDescription)}
        return model.shortState
    }
    func execute(_ name:String)async throws {
        try checkStudio(!captureLock && !finishing && !busy,"Der vorherige Befehl läuft noch.")
        captureLock=true;defer{captureLock=false}
        switch name{
        case "mute","unmute","toggle-mute":
            try mute(name=="mute" || (name=="toggle-mute" && !muted))
        case "start":try await startRecording()
        case "stop":
            try checkStudio(isRecording || liveState?.active != nil,"Keine aktive Aufnahme.")
            try await stopRecording()
        case "toggle-recording":
            if isRecording || liveState?.active != nil{try await stopRecording()}
            else{try await startRecording()}
        default:throw StudioError("Unbekannter Befehl.")
        }
    }
    func control(_ name:String){
        Task{do{try await execute(name)}catch{present(error)}}
    }
}
struct OpenStudioIntent:AppIntent {
    static let title:LocalizedStringResource="Studio öffnen"
    static let openAppWhenRun=true
    func perform()async throws->some IntentResult & ReturnsValue<String>{
        .result(value:try await StudioModel.command("open"))
    }
}
struct MuteStudioIntent:AppIntent {
    static let title:LocalizedStringResource="Mikrofon stummschalten"
    func perform()async throws->some IntentResult & ReturnsValue<String>{
        .result(value:try await StudioModel.command("mute"))
    }
}
struct ToggleStudioIntent:AppIntent {
    static let title:LocalizedStringResource="Aufnahme umschalten"
    func perform()async throws->some IntentResult & ReturnsValue<String>{
        .result(value:try await StudioModel.command("toggle-recording"))
    }
}
struct StopStudioIntent:AppIntent {
    static let title:LocalizedStringResource="Aufnahme stoppen"
    func perform()async throws->some IntentResult & ReturnsValue<String>{
        .result(value:try await StudioModel.command("stop"))
    }
}
struct StudioShortcuts:AppShortcutsProvider {
    static var appShortcuts:[AppShortcut]{
        AppShortcut(intent:OpenStudioIntent(),phrases:["Öffne das Studio in \(.applicationName)"],shortTitle:"Studio öffnen",systemImageName:"waveform")
        AppShortcut(intent:MuteStudioIntent(),phrases:["Schalte das Mikrofon in \(.applicationName) stumm"],shortTitle:"Mikrofon stummschalten",systemImageName:"mic.slash")
        AppShortcut(intent:ToggleStudioIntent(),phrases:["Schalte die Aufnahme in \(.applicationName) um"],shortTitle:"Aufnahme umschalten",systemImageName:"record.circle")
        AppShortcut(intent:StopStudioIntent(),phrases:["Stoppe die Aufnahme in \(.applicationName)"],shortTitle:"Aufnahme stoppen",systemImageName:"stop.circle")
    }
}

@objc(StudioScriptCommand) final class StudioScriptCommand:NSScriptCommand {
    override func performDefaultImplementation()->Any?{
        guard let action=directParameter as? String else{return "Ungültiger Befehl"}
        suspendExecution()
        Task{@MainActor in
            do{let result=try await StudioModel.command(action);resumeExecution(withResult:result)}
            catch{
                scriptErrorNumber = -1708
                scriptErrorString=(error as? CommandIssue)?.details ?? error.localizedDescription
                resumeExecution(withResult:nil)
            }
        }
        return nil
    }
}
