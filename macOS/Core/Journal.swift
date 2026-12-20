import Foundation

final class Journal: @unchecked Sendable {
    let root: URL
    let db: Database
    let projects: URL
    init(_ url: URL) throws {
        root = url
        projects = url.appendingPathComponent("Studios", isDirectory: true)
        try FileManager.default.createDirectory(
            at: projects, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        db = try Database(url.appendingPathComponent("aufnahmen.sqlite"))
    }
    func save<T: Encodable>(_ key: String, _ value: T) throws {
        try db.run("INSERT OR REPLACE INTO settings VALUES(?,?)", [key, try JSONEncoder().encode(value)])
    }
    func read<T: Decodable>(_ key: String, as type: T.Type) throws -> T? {
        try db.query("SELECT body FROM settings WHERE key=?", [key]) {
            try JSONDecoder().decode(type, from: $0.data(0))
        }.first
    }
    @discardableResult
    func register(_ studio: Studio) throws -> URL {
        try checkStudio(
            UUID(uuidString: studio.id) != nil && UUID(uuidString: studio.member) != nil, "Ungültige Studio-ID.")
        try db.run(
            "INSERT OR IGNORE INTO rooms VALUES(?,?,?,?,?,?)",
            [studio.id, studio.title, studio.member, studio.name, studio.role, studio.origin])
        let existing = try room(studio.id)
        try checkStudio(studio == existing, "Das Studio gehört auf diesem Mac bereits zu einem anderen Zugang.")
        let dir = projects.appendingPathComponent(studio.directory, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }
    // Replacement is only for a revoked guest seat in exactly the same
    // studio. Earlier takes keep their original roster and bytes.
    func canReplace(_ prior: Studio) throws {
        let current = try room(prior.id)
        try checkStudio(
            prior.isRemote && prior.role == "guest" && current == prior,
            "Der gespeicherte Gastzugang hat sich geändert.")
        let old = try takes(prior.id)
        try checkStudio(
            old.allSatisfy { $0.acked && $0.pending == 0 },
            "Der frühere Zugang wurde beendet. Hier liegen noch unbestätigte Spuren. Sichere sie unter Aufnahmen. Öffne die neue Einladung im Browser, um sie getrennt zu halten."
        )
    }
    func renewGuest(_ prior: Studio, with next: Studio) throws {
        try db.transaction {
            try canReplace(prior)
            try checkStudio(
                next.id == prior.id && next.origin == prior.origin && next.name == prior.name
                    && next.role == "guest" && next.title == prior.title && UUID(uuidString: next.member) != nil
                    && next.member != prior.member, "Die neue Einladung gehört nicht zum gespeicherten Studio.")
            try db.run("UPDATE rooms SET member=? WHERE id=? AND member=?", [next.member, prior.id, prior.member])
            try checkStudio(try room(next.id) == next, "Der neue Gastzugang konnte nicht gespeichert werden.")
        }
    }
    func rooms() throws -> [Studio] {
        try db.query("SELECT id,title,member,name,role,origin FROM rooms ORDER BY rowid DESC") {
            Studio(
                id: $0.str(0), title: $0.str(1), member: $0.str(2), name: $0.str(3), role: $0.str(4),
                origin: $0.str(5))
        }
    }
    func room(_ id: String) throws -> Studio {
        guard let r = try rooms().first(where: { $0.id == id }) else { throw StudioError("Unbekanntes Studio.") }
        return r
    }
    func directory(_ take: Take) throws -> URL {
        let r = try room(take.room)
        return projects.appendingPathComponent(r.directory, isDirectory: true).appendingPathComponent(
            take.fileName, isDirectory: true)
    }
    func start(_ room: Studio, id: String, title: String, start: Int64, kind: String = "record") throws {
        try checkStudio(
            UUID(uuidString: id) != nil && !title.isEmpty, "Eine Aufnahme braucht einen Namen und eine Kennung.")
        try db.transaction {
            try db.run(
                "INSERT INTO takes(id,room,title,start,kind,state) VALUES(?,?,?,?,?,'writing')",
                [id, room.id, title, start, kind])
            try db.run("INSERT INTO roster VALUES(?,?,?)", [id, room.member, room.name])
        }
    }
    static let takeSQL = """
        SELECT t.id,t.room,t.title,t.start,t.kind,t.state,t.note,t.exported,
        (SELECT COUNT(*) FROM parts WHERE take=t.id AND sent=0),
        (SELECT COUNT(*) FROM parts WHERE take=t.id AND sent=1),
        (SELECT COUNT(*) FROM parts WHERE take=t.id) FROM takes t
        """
    private func selection(_ clause: String, _ values: [Any]) throws -> [Take] {
        try db.query(Self.takeSQL + " " + clause, values) {
            Take(
                id: $0.str(0), room: $0.str(1), title: $0.str(2), start: $0.num(3), kind: $0.str(4),
                state: $0.str(5), note: $0.str(6), exported: $0.n(7) == 1, pending: $0.n(8), sent: $0.n(9),
                total: $0.n(10))
        }
    }
    func takes(_ room: String? = nil) throws -> [Take] {
        if let room { return try selection("WHERE t.room=? ORDER BY t.start DESC", [room]) }
        return try selection("ORDER BY t.start DESC", [])
    }
    func take(_ id: String) throws -> Take {
        guard let t = try selection("WHERE t.id=?", [id]).first else {
            throw StudioError("Aufnahme nicht gefunden.")
        }
        return t
    }
    func repair() throws {
        try db.transaction {
            try db.run("UPDATE parts SET retryAt=0 WHERE sent=0 AND retryAt>0")
            try db.run(
                "UPDATE takes SET state='partial',note='Die App wurde während der Aufnahme beendet. Die letzten gesicherten Abschnitte sind erhalten.' WHERE state='writing' AND kind='record'"
            )
            for t in try takes() where t.kind == "record" && t.interrupted {
                if try read("pendingStop." + t.id, as: Bool.self) == nil { try save("pendingStop." + t.id, true) }
            }
        }
    }
    func discardImport(_ id: String) throws {
        try db.transaction {
            let t = try take(id)
            try checkStudio(
                t.kind == "asset" && !t.closed && t.sent == 0,
                "Ein abgeschlossener Import lässt sich nicht abbrechen.")
            try db.run("DELETE FROM parts WHERE take=?", [id])
            try db.run("DELETE FROM roster WHERE take=?", [id])
            try db.run("DELETE FROM takes WHERE id=?", [id])
            try db.run("DELETE FROM settings WHERE key=?", ["import." + id])
        }
    }
    func close(_ id: String, note: String = "") throws {
        try db.run(
            "UPDATE takes SET state=?,note=? WHERE id=? AND state='writing'",
            [note.isEmpty ? "closed" : "partial", note, id])
    }
    func roster(_ take: String) throws -> [String: String] {
        Dictionary(
            uniqueKeysWithValues: try db.query("SELECT member,name FROM roster WHERE take=?", [take]) {
                ($0.str(0), $0.str(1))
            })
    }
    static let cols = "member,track,seq,pos,size,sha,atUs,durationUs,format"
    private func describe(_ r: Database.Row) throws -> Part {
        guard let lane = Lane(rawValue: r.str(1)) else { throw StudioError("Unbekannte Spur.") }
        return Part(
            member: r.str(0), track: lane, seq: r.n(2), pos: r.num(3), size: r.n(4), sha: r.str(5), atUs: r.num(6),
            durationUs: r.num(7), format: r.str(8))
    }
    func parts(_ id: String) throws -> [Part] {
        try db.query("SELECT \(Self.cols) FROM parts WHERE take=? ORDER BY member,track,seq", [id], describe)
    }
    @discardableResult
    func append(
        _ id: String, member: String, lane: Lane, at: Int64, duration: Int64, format: String, data: Data,
        received: Part? = nil
    ) throws -> Part {
        try checkStudio(
            !data.isEmpty && data.count <= 16 * 1024 * 1024 && at >= 0 && duration >= 0,
            "Abschnitt ist leer, beschädigt oder zu groß.")
        let sha = data.sha256
        return try db.transaction {
            let last = try db.query(
                "SELECT \(Self.cols) FROM parts WHERE take=? AND member=? AND track=? ORDER BY seq DESC LIMIT 1",
                [id, member, lane.rawValue], describe
            ).first
            let part = Part(
                member: member, track: lane, seq: (last?.seq ?? -1) + 1,
                pos: (last?.pos ?? 0) + Int64(last?.size ?? 0), size: data.count, sha: sha, atUs: at,
                durationUs: duration, format: format)
            if let received {
                try checkStudio(received == part, "Empfangener Abschnitt passt nicht zum Projekt.")
            } else {
                let allowed = try db.query(
                    "SELECT 1 FROM takes t JOIN rooms r ON t.room=r.id WHERE t.id=? AND t.state='writing' AND r.member=?",
                    [id, member]
                ) { _ in true }
                try checkStudio(!allowed.isEmpty, "Die Aufnahme wurde bereits abgeschlossen.")
            }
            if let last {
                try checkStudio(
                    at >= last.atUs && last.format == format,
                    "Zeitmarke oder Format der Spur hat sich unerwartet geändert.")
            }
            try db.run(
                "INSERT INTO parts(take,\(Self.cols),body,sent) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                [
                    id, member, lane.rawValue, part.seq, part.pos, part.size, sha, at, duration, format, data,
                    received == nil ? 0 : 1,
                ])
            try db.run("UPDATE takes SET exported=0 WHERE id=? AND exported!=0", [id])
            return part
        }
    }
    private func key(_ id: String, _ p: Part) -> [Any] { [id, p.member, p.track.rawValue, p.seq, p.sha] }
    private static let condition = "take=? AND member=? AND track=? AND seq=? AND sha=?"
    func data(_ id: String, _ p: Part) throws -> Data {
        guard
            let b = try db.query("SELECT body FROM parts WHERE " + Self.condition, key(id, p), { $0.data(0) })
                .first, b.count == p.size, b.sha256 == p.sha
        else { throw StudioError("Die gespeicherte Spur ist beschädigt.") }
        return b
    }
    func pending(_ id: String, now: Int64 = clockMS()) throws -> Part? {
        try db.query(
            """
            SELECT \(Self.cols) FROM parts p WHERE take=? AND sent=0 AND retryAt<=?
            AND NOT EXISTS(SELECT 1 FROM parts b WHERE b.take=p.take AND b.member=p.member
            AND b.track=p.track AND b.seq<p.seq AND b.sent=0) ORDER BY rowid LIMIT 1
            """, [id, now], describe
        ).first
    }
    func confirm(_ id: String, _ p: Part) throws {
        try db.run("UPDATE parts SET sent=1,retryAt=0 WHERE " + Self.condition, key(id, p))
    }
    func deferUpload(_ id: String, _ p: Part) throws {
        try db.run(
            "UPDATE parts SET retries=retries+1,retryAt=?+MIN(30000,500*(1<<MIN(retries,6))) WHERE "
                + Self.condition, [clockMS()] + key(id, p))
    }
    func confirmTake(_ id: String) throws {
        try db.run(
            """
            UPDATE takes SET state=CASE WHEN state='partial' THEN 'sentPartial' ELSE 'sent' END
            WHERE id=? AND state IN ('closed','partial') AND NOT EXISTS(SELECT 1 FROM parts WHERE take=? AND sent=0)
            """, [id, id])
    }
    func exportFinished(_ id: String, expected: Int) throws {
        try db.run(
            "UPDATE takes SET exported=1 WHERE id=? AND (SELECT count(*) FROM parts WHERE take=?)=?",
            [id, id, expected])
    }
    func prepare(_ manifest: Manifest, for studio: Studio) throws {
        try checkStudio(studio.id == manifest.room && UUID(uuidString: manifest.id) != nil, "Fremde Aufnahme.")
        try db.transaction {
            try db.run(
                "INSERT OR IGNORE INTO takes(id,room,title,start,kind,state) VALUES(?,?,?,?,?,'received')",
                [manifest.id, studio.id, manifest.title, manifest.start, manifest.kind])
            let existing = try take(manifest.id)
            try checkStudio(existing.room == studio.id, "Eine andere Aufnahme verwendet dieselbe Kennung.")
            for p in manifest.people {
                try checkStudio(UUID(uuidString: p.id) != nil, "Unbekannte Kennung.")
                try db.run("INSERT OR REPLACE INTO roster VALUES(?,?,?)", [manifest.id, p.id, p.name])
            }
            if !manifest.incompleteNames.isEmpty {
                let affected = manifest.incompleteNames.joined(separator: ", ")
                let warning =
                    "Unterbrochene Spur von " + affected + ". Nur die bestätigten Abschnitte stehen zur Verfügung."
                try db.run(
                    "UPDATE takes SET note=?,exported=0 WHERE id=? AND note!=? AND state NOT IN ('partial','sentPartial')",
                    [warning, manifest.id, warning])
            }
            try save("manifest." + manifest.id, manifest)
        }
    }
}
