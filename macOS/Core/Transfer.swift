import Foundation

struct ProgressReport:Sendable {
    var uploaded=0,received=0
    var failures=[String]()
    var firstError:String?{failures.first}
}

actor Transfer {
    let store:Journal
    private var running=Set<String>()
    init(_ store:Journal){self.store=store}

    func cycle(room:Studio,token:String,receive:Bool=true,limit:Int=10)async->ProgressReport {
        var result=ProgressReport()
        guard room.isRemote, running.insert(room.id).inserted else{return result}
        defer { running.remove(room.id) }
        do {
            let client=try Service(room.origin,token:token)
            let takes=try store.takes(room.id)
            for take in takes where !take.acked && take.state != "received" && (take.total>0 || take.interrupted){
                do{
                    if take.kind=="asset" {
                        // Only publish fully imported material, even if Finder is still copying.
                        guard take.state=="closed" else{continue}
                        let _: [String:String]=try await client.post("assets",["title":take.title,"id":take.id])
                    }
                    while result.uploaded<limit,let p=try store.pending(take.id) {
                        do{
                            try Task.checkCancellation()
                            try await client.push(take.id,p,store.data(take.id,p))
                            try store.confirm(take.id,p)
                            result.uploaded+=1
                        }catch{
                            try store.deferUpload(take.id,p)
                            throw error
                        }
                    }
                    guard take.closed,try store.take(take.id).pending==0 else{continue}
                    let own=try store.parts(take.id).filter{$0.member==room.member}
                    guard !own.isEmpty || take.interrupted else{continue}
                    let totals:[[String:Any]]=Dictionary(grouping:own,by:\.track).map{lane,parts in
                        ["track":lane.rawValue,"n":parts.count,"bytes":parts.reduce(0){$0+$1.size}]
                    }
                    let q:[String:Bool]=try await client.post("finish/"+take.id,["tracks":totals,"interrupted":take.interrupted])
                    try checkStudio(q["complete"]==true,"Die Bestätigung des Abschlusses fehlt.")
                    try store.confirmTake(take.id)
                }catch {result.failures.append(error.localizedDescription)}
            }
            if receive && room.role=="host" {
                let index:[Manifest]=try await client.get("archive")
                for t in index where t.stop != nil && result.received<limit {
                    do {
                        try checkStudio(UUID(uuidString:t.id) != nil && t.room==room.id,"Fremde Aufnahme.")
                        if let prior=try store.read("manifest."+t.id,as:Manifest.self),prior.finalized,t.finalized,prior.complete==t.complete,
                           try store.take(t.id).total==prior.chunks?.count {continue}
                        let m:Manifest=try await client.get("takes/"+t.id)
                        try checkStudio(m.id==t.id,"Nicht zugehöriger Stand.")
                        try store.prepare(m,for:room)
                        let current=try store.parts(m.id)
                        let existing=Dictionary(uniqueKeysWithValues:current.map{($0.member+"/"+$0.track.rawValue+"/\($0.seq)",$0)})
                        for p in (m.chunks ?? []) where result.received<limit {
                            try checkStudio(m.people.contains{$0.id==p.member} && UUID(uuidString:p.member) != nil &&
                                p.seq>=0 && p.size>0 && p.size<=16*1024*1024 && p.atUs>=0 && p.atUs<864000000000 &&
                                p.durationUs>=0 && p.durationUs<864000000000 && MediaImport.formats.contains(p.format),"Ungültige Spurendaten.")
                            if let known=existing[p.member+"/"+p.track.rawValue+"/\(p.seq)"]{
                                try checkStudio(known==p,"Der Server enthält eine abweichende Fassung.")
                                continue
                            }
                            try StudioPaths.writable(store.root)
                            let data=try await client.request("media/\(m.id)/\(p.member)/\(p.track.rawValue)/\(p.seq)")
                            try store.append(m.id,member:p.member,lane:p.track,at:p.atUs,duration:p.durationUs,format:p.format,data:data,received:p)
                            result.received+=1
                        }
                    }catch{result.failures.append(error.localizedDescription)}
                }
            }
        } catch { result.failures.append(error.localizedDescription) }
        return result
    }
}

enum MediaImport {
    static let formats:Set<String>=["wav","mov","mp4","webm","weba","m4a","aac","flac","mp3","aif","aiff","caf","m4v","ogg"]
    static func add(_ url:URL,name:String?=nil,room:Studio,journal:Journal)throws->Take{
        let fileName=name ?? url.lastPathComponent
        let ext=(fileName as NSString).pathExtension.lowercased()
        try checkStudio(formats.contains(ext) && fileName.count<=128 && !fileName.contains("/") && fileName==StudioPaths.safe(fileName,max:128),"Eine unterstützte Audio- oder Videodatei wählen.")
        try checkStudio(room.role=="host","Nur die Leitung darf Medien importieren.")
        let info=try url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey])
        try checkStudio(info.isRegularFile==true && info.isSymbolicLink != true && (info.fileSize ?? 0)>0,"Die Quelldatei ist leer oder kein reguläres Medium.")
        try StudioPaths.writable(journal.root,reserve:2_000_000_000+Int64(info.fileSize ?? 0)*2)
        let id=UUID().uuidString.lowercased(),file=try FileHandle(forReadingFrom:url)
        defer{try? file.close()}
        try journal.start(room,id:id,title:fileName,start:clockMS(),kind:"asset")
        do {
            var n=0
            while let data=try file.read(upToCount:2*1024*1024),!data.isEmpty{
                try journal.append(id,member:room.member,lane:.asset,at:0,duration:0,format:ext,data:data)
                n+=data.count
            }
            try checkStudio(n==info.fileSize,"Das Medium wurde während des Imports verändert.")
            try journal.close(id)
        }catch{try? journal.close(id,note:error.localizedDescription);throw error}
        return try journal.take(id)
    }
}
