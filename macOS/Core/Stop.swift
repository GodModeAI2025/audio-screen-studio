extension Journal {
    func resumeNow(_ room: String) throws {
        try db.run("UPDATE parts SET retryAt=0 WHERE sent=0 AND take IN(SELECT id FROM takes WHERE room=?)", [room])
    }
    func retryStops(room: Studio, token: String) async throws {
        for t in try takes(room.id) where t.kind == "record" && t.interrupted {
            guard try read("pendingStop." + t.id, as: Bool.self) == true else { continue }
            let api = try Service(room.origin, token: token)
            let latest: Manifest = try await api.get("takes/" + t.id)
            if latest.stop == nil {
                struct Stopped: Decodable { let take: String }
                let _: Stopped = try await api.post("act", ["op": "stop", "take": t.id])
            }
            try save("pendingStop." + t.id, false)
        }
    }
}
