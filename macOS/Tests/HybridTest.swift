import Foundation

// Two independent native journals, sockets and uploaders. The harness stops the
// actual service and later kills only this test process, with pending uploads.
struct Event: Decodable {
    let take: String
    var start: Int64?
}
func signal(_ token: String, _ base: String) async throws -> URLSessionWebSocketTask {
    let sock = URLSession.shared.webSocketTask(
        with: URL(string: base.replacingOccurrences(of: "http:", with: "ws:") + "/v1/signal")!)
    sock.resume()
    try await sock.send(.string(#"{"id":1,"op":"auth","data":{"token":"\#(token)"}}"#))
    guard case .string(let s) = try await sock.receive(), s.contains("result") else {
        throw StudioError("Anmeldung fehlgeschlagen.")
    }
    return sock
}
struct Peer: Codable { let studio: Studio, token: String }
struct Run: Codable { let h: Peer, g: Peer, id: String, count: Int }
@main struct HybridTest {
    static func main() async throws {
        setbuf(stdout, nil)
        let dir = URL(fileURLWithPath: CommandLine.arguments[1])
        let env = ProcessInfo.processInfo.environment
        let base = env["TEST_SERVICE"]!
        let key = env["TEST_KEY"]!
        let seconds = Int(env["TEST_SECONDS"]!)!
        let a = try Journal(dir.appendingPathComponent("h"))
        let b = try Journal(dir.appendingPathComponent("g"))
        let ha = Transfer(a)
        let gb = Transfer(b)
        let resume = dir.appendingPathComponent("restart.json")
        if FileManager.default.fileExists(atPath: resume.path) {
            try a.repair()
            try b.repair()
            let state = try JSONDecoder().decode(Run.self, from: Data(contentsOf: resume))
            let h = state.h
            let g = state.g
            let take = state.id
            let before = try b.take(take)
            try checkStudio(
                before.pending > 0 && before.sent > 0, "Die Probe benötigt quittierte und ausstehende Medien.")
            let count = try b.db.query("SELECT sum(retries) FROM parts WHERE take=?", [take]) { $0.n(0) }[0]
            try checkStudio(count > 0, "Es gab keine echten Verbindungsfehler.")
            for _ in 0..<90 {
                _ = await gb.cycle(room: g.studio, token: g.token, limit: 32)
                _ = await ha.cycle(room: h.studio, token: h.token, limit: 32)
                if let manifest = try a.read("manifest." + take, as: Manifest.self), manifest.complete,
                    try a.parts(take).count == manifest.chunks?.count
                {
                    break
                }
                try await Task.sleep(for: .milliseconds(500))
            }
            let m: Manifest = try await Service(base, token: h.token).get("takes/" + take)
            try checkStudio(
                m.complete && m.people.count == 2 && (try b.take(take)).acked, "Unvollständiger Abschluss.")
            let local = try a.parts(take)
            try checkStudio(local == m.chunks, "Der Host hat nicht alle Teile.")
            for peer in [h, g] {
                let target = local.filter { $0.member == peer.studio.member }
                let reference = peer.studio.id == h.studio.id && peer.studio.member == h.studio.member ? a : b
                var samples = 0
                var frames = 0
                for p in target {
                    let data = try a.data(take, p)
                    try checkStudio(
                        data == (try reference.data(take, p)), "Gast- und Host-Daten unterscheiden sich.")
                    if p.track == .audio {
                        let expect = PCMConverter.encode(
                            Signal.pcm(samples, length: 48000, hz: peer.studio.role == "host" ? 440 : 650))
                        try checkStudio(data.dropFirst(44) == expect, "Ton fehlt bei Sample \(samples).")
                        samples += 48000
                    } else {
                        let path = dir.appendingPathComponent("\(peer.studio.role)-\(p.seq).mov")
                        try data.write(to: path)
                        frames += 1
                    }
                }
                try checkStudio(
                    samples == state.count * 48000 && frames == (state.count + 1) / 2, "Lücke in den Spuren.")
                print("\(peer.studio.role): \(samples) Samples bitgleich, \(frames) Movie-Segmente vollständig.")
            }
            print(
                "PASS Nach SIGKILL \(before.pending) ausstehende, \(before.sent) zuvor quittierte Teile. \(count) Wiederholungen protokolliert. \(local.count) Teile auf dem Host."
            )
            return
        }
        let admin = try Service(base, token: key)
        let head: AccessKey = try await admin.post("rooms", ["name": "Leitung", "title": "60 Sekunden"])
        let gkey: AccessKey = try await admin.post(
            "join", ["name": "Gast", "room": head.room, "invite": head.invite!])
        let hs = try Service(base, token: head.token)
        let gs = try Service(base, token: gkey.token)
        let h = Peer(
            studio: Studio(
                id: head.room, title: "Test", member: head.member, name: "Leitung", role: "host", origin: base),
            token: head.token)
        let g = Peer(
            studio: Studio(
                id: head.room, title: "Test", member: gkey.member, name: "Gast", role: "guest", origin: base),
            token: gkey.token)
        let sockA = try await signal(h.token, base)
        let sockB = try await signal(g.token, base)
        let _: [String: Bool] = try await hs.post("act", ["op": "admit", "id": gkey.member])
        for c in [hs, gs] { let _: [String: Bool] = try await c.post("act", ["op": "consent", "yes": true]) }
        // This deterministic disk test has no WebRTC inputs. The network API
        // must reject an attempt to start it as a live call, even with consent.
        do {
            let _: Event = try await hs.post("act", ["op": "start"])
            throw StudioError("Aufnahme ohne Medienweg freigegeben.")
        } catch let e as HTTPFailure where e.code == 409 && e.reason.contains("Medienverbindung") {
            print("PASS Reine Steuerverbindungen berechtigen nicht zum Aufnahmestart.")
        }
        try Data().write(to: dir.appendingPathComponent("mediaFixture"))
        let path = dir.appendingPathComponent("take.json")
        for _ in 0..<200 {
            if FileManager.default.fileExists(atPath: path.path) { break }
            try await Task.sleep(for: .milliseconds(25))
        }
        let evt = try JSONDecoder().decode(Event.self, from: Data(contentsOf: path))
        let id = evt.take
        try a.register(h.studio)
        try b.register(g.studio)
        try a.start(h.studio, id: id, title: "Probe", start: evt.start!)
        try b.start(g.studio, id: id, title: "Probe", start: evt.start!)
        let aud = [
            AudioWriter(journal: a, take: id, member: h.studio.member, rate: 48000),
            AudioWriter(journal: b, take: id, member: g.studio.member, rate: 48000),
        ]
        let vid = [
            VideoWriter(journal: a, take: id, member: h.studio.member, lane: .video),
            VideoWriter(journal: b, take: id, member: g.studio.member, lane: .video),
        ]
        let started = ticksUs()
        let secondsTotal = seconds + 9
        for i in 0..<(secondsTotal * 15) {
            for index in 0...1 {
                try aud[index].push(
                    PCMConverter.encode(Signal.pcm(i * 3200, length: 3200, hz: index == 0 ? 440 : 650)))
                try vid[index].push(Signal.frame(i + index * 1000), us: Int64(i) * 1_000_000 / 15)
            }
            if i == 44 {
                for _ in 0..<2 {
                    _ = await ha.cycle(room: h.studio, token: h.token, receive: false)
                    _ = await gb.cycle(room: g.studio, token: g.token)
                }
                try Data().write(to: dir.appendingPathComponent("disconnect"))
            }
            if i % 15 == 0 && i >= 45 {
                Task {
                    _ = await ha.cycle(room: h.studio, token: h.token, receive: false, limit: 2)
                    _ = await gb.cycle(room: g.studio, token: g.token, limit: 2)
                }
            }
            let us = started + Int64(i + 1) * 1_000_000 / 15 - ticksUs()
            if us > 0 { try await Task.sleep(nanoseconds: UInt64(us) * 1000) }
        }
        for item in aud { try item.finish() }
        for item in vid { try item.finish() }
        try a.close(id)
        try b.close(id)
        let _: Event = try await hs.post("act", ["op": "stop", "take": id])
        sockA.cancel()
        sockB.cancel()
        let state = Run(h: h, g: g, id: id, count: secondsTotal)
        try JSONEncoder().encode(state).write(to: resume, options: .atomic)
        print("Warten auf SIGKILL")
        try await Task.sleep(for: .seconds(20))
        throw StudioError("Der Testprozess wurde nicht beendet.")
    }
}
