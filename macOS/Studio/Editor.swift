import AVKit
import CryptoKit
import SwiftUI
import WebKit

private struct StudioPlayer:NSViewRepresentable {
    let player:AVPlayer?
    func makeNSView(context:Context)->AVPlayerView{
        let view=AVPlayerView()
        view.controlsStyle = .inline
        view.player=player
        return view
    }
    func updateNSView(_ view:AVPlayerView, context:Context){if view.player !== player {view.player=player}}
    static func dismantleNSView(_ view:AVPlayerView,coordinator:()){view.player?.pause();view.player=nil}
}

struct EditorView:View {
    let model:StudioModel,take:Take
    @Environment(\.dismiss) private var dismiss
    @State private var selected=""
    @State private var player:AVPlayer?
    @State private var duration=0.0
    @State private var message=""
    @State private var video=false
    @State private var result:URL?
    @State private var exporting=false
    var items:[TrackFile]{model.albums[take.id]?.tracks ?? []}
    var source:URL?{
        guard let item=items.first(where:{$0.id==selected}),let root=try? model.journal.directory(take)else{return nil}
        return root.appendingPathComponent(item.file)
    }
    var body:some View {
        VStack(alignment:.leading,spacing:15){
            HStack{
                Text(take.title).font(.title2.bold()).lineLimit(1)
                Spacer()
                Button("Fertig"){dismiss()}.keyboardShortcut(.cancelAction).disabled(exporting)
            }
            Picker("Spur",selection:$selected){
                if selected.isEmpty{Text("Spur laden …").tag("")}
                ForEach(items){t in Text(t.name+" · "+t.lane.label+" · "+String(t.member.prefix(6))).tag(t.id)}
            }.disabled(exporting)
            StudioPlayer(player:player).frame(minHeight:245).clipShape(.rect(cornerRadius:12))
            if duration>0,let source{
                EditControls(seconds:duration,perform:{op,start,end in try await edit(source:source,op:op,start:start,end:end)})
                    .frame(height:164).id(source)
            }
            HStack{
                if let source{ShareLink(item:source){Label("Original teilen",systemImage:"square.and.arrow.up")}}
                Text(message).foregroundStyle(.secondary).textSelection(.enabled).lineLimit(3)
                Spacer()
                if let result{Button("Im Finder zeigen"){NSWorkspace.shared.activateFileViewerSelecting([result])}}
            }
        }.frame(width:700,height:615).padding(24)
        .onAppear{selected=items.first?.id ?? ""}
        .task(id:selected){
            player?.pause();duration=0;message="";result=nil
            guard let source else{return}
            do{
                let asset=AVURLAsset(url:source)
                let seconds=try await asset.load(.duration).seconds
                let visuals=try await asset.loadTracks(withMediaType:.video)
                let playable=try await asset.load(.isPlayable)
                try Task.checkCancellation()
                try checkStudio(playable && seconds.isFinite && seconds>0,"Diese Spur lässt sich nur im Original öffnen.")
                video = !visuals.isEmpty
                player=AVPlayer(playerItem:AVPlayerItem(asset:asset));duration=seconds
                message=video ? "Schnitt als MOV. Das Original bleibt erhalten.":"Schnitt als WAV. Das Original bleibt erhalten."
            }catch is CancellationError{}catch{
                player=nil;message="Dieses Medienformat lässt sich auf diesem Mac nur im Original teilen."
            }
        }
        .onDisappear{player?.pause()}
        .interactiveDismissDisabled(exporting)
    }
    func edit(source:URL,op:String,start:Double,end:Double)async throws{
        guard !exporting, self.source==source else{return}
        if op=="preview"{
            player?.currentItem?.forwardPlaybackEndTime=CMTime(seconds:end,preferredTimescale:48000)
            await player?.seek(to:CMTime(seconds:start,preferredTimescale:48000),toleranceBefore:.zero,toleranceAfter:.zero)
            player?.play()
        }else{
            exporting=true;message="Export läuft …";defer{exporting=false}
            let url=source.deletingLastPathComponent().appendingPathComponent("Schnitt · "+UUID().uuidString.prefix(8)+(video ? ".mov":".wav"))
            do{
                try await MediaExport.extract(source,from:start,until:end,to:url)
                result=url;message="Gesichert · "+url.lastPathComponent;model.pingFinder(take)
            }catch{message=error.localizedDescription;throw error}
        }
    }
}

struct EditControls:NSViewRepresentable{
    let seconds:Double
    let perform:@MainActor (String,Double,Double)async throws->Void
    func makeCoordinator()->Coordinator{Coordinator(self)}
    func makeNSView(context:Context)->WKWebView{
        let configuration=WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.userContentController.add(context.coordinator,name:"edit")
        let view=WKWebView(frame:.zero,configuration:configuration)
        view.navigationDelegate=context.coordinator
        if let file=context.coordinator.file{view.loadFileURL(file,allowingReadAccessTo:file.deletingLastPathComponent())}
        return view
    }
    func updateNSView(_ view:WKWebView,context:Context){context.coordinator.controls=self}
    static func dismantleNSView(_ view:WKWebView,coordinator:Coordinator){
        view.configuration.userContentController.removeScriptMessageHandler(forName:"edit")
        view.stopLoading();view.navigationDelegate=nil
    }
    @MainActor final class Coordinator:NSObject,WKScriptMessageHandler,WKNavigationDelegate {
        var controls:EditControls
        let key=SymmetricKey(size:.bits256).withUnsafeBytes{Data($0).base64url}
        let file=Bundle.main.url(forResource:"index",withExtension:"html",subdirectory:"Editor")?.standardizedFileURL
        init(_ value:EditControls){controls=value}
        func webView(_ view:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
            decisionHandler(file != nil && action.targetFrame?.isMainFrame==true && action.request.url?.standardizedFileURL==file ? .allow:.cancel)
        }
        func webView(_ view:WKWebView,didFinish navigation:WKNavigation!){
            guard view.url?.standardizedFileURL==file else{return}
            view.callAsyncJavaScript("configure(key,seconds)",arguments:["key":key,"seconds":controls.seconds],in:nil,in:.page){_ in}
        }
        func userContentController(_ handler:WKUserContentController,didReceive message:WKScriptMessage){
            guard message.frameInfo.isMainFrame,let file,message.frameInfo.request.url?.standardizedFileURL==file,
                  let args=message.body as? [String:Any],args["session"] as? String==key,
                  let action=args["action"] as? String,["export","preview"].contains(action),
                  let start=args["start"] as? Double,let end=args["end"] as? Double,
                  start>=0,end>start,end<=controls.seconds else{return}
            Task{ @MainActor in
                try? await controls.perform(action,start,end)
                _ = try? await message.webView?.evaluateJavaScript("done()")
            }
        }
    }
}
