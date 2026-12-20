import Foundation
import SQLite3

// Serialize statements on each connection. BEGIN IMMEDIATE also serializes the
// Finder extension and the app. No database or file access on the audio thread.
final class Database: @unchecked Sendable {
    private let lock = NSRecursiveLock()
    private let db: OpaquePointer
    init(_ url: URL) throws {
        var handle: OpaquePointer?
        let code = sqlite3_open_v2(
            url.path, &handle, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil)
        guard code == SQLITE_OK, let handle else {
            if let handle { sqlite3_close(handle) }
            throw StudioError("Lokale Studio-Datenbank lässt sich nicht öffnen.")
        }
        db = handle
        sqlite3_busy_timeout(db, 8_000)
        try batch(
            """
            PRAGMA journal_mode=WAL;
            PRAGMA synchronous=FULL;
            PRAGMA foreign_keys=ON;
            PRAGMA trusted_schema=OFF;
            CREATE TABLE IF NOT EXISTS rooms(
              id TEXT PRIMARY KEY, title TEXT NOT NULL, member TEXT NOT NULL,
              name TEXT NOT NULL, role TEXT NOT NULL, origin TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS takes(
              id TEXT PRIMARY KEY,room TEXT NOT NULL REFERENCES rooms(id),title TEXT NOT NULL,
              start INTEGER NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',
              exported INTEGER NOT NULL DEFAULT 0);
            CREATE TABLE IF NOT EXISTS parts(
              take TEXT NOT NULL REFERENCES takes(id),member TEXT NOT NULL,track TEXT NOT NULL,
              seq INTEGER NOT NULL,pos INTEGER NOT NULL,size INTEGER NOT NULL,sha TEXT NOT NULL,
              atUs INTEGER NOT NULL,durationUs INTEGER NOT NULL,format TEXT NOT NULL,
              body BLOB NOT NULL,sent INTEGER NOT NULL DEFAULT 0,retries INTEGER NOT NULL DEFAULT 0,
              retryAt INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(take,member,track,seq));
            CREATE INDEX IF NOT EXISTS unsent ON parts(sent,retryAt,take);
            CREATE INDEX IF NOT EXISTS byroom ON takes(room,start);
            CREATE TABLE IF NOT EXISTS roster(
              take TEXT NOT NULL REFERENCES takes(id),member TEXT NOT NULL,name TEXT NOT NULL,
              PRIMARY KEY(take,member));
            CREATE TABLE IF NOT EXISTS settings(
              key TEXT PRIMARY KEY,body BLOB NOT NULL);
            """)
    }
    deinit { sqlite3_close_v2(db) }
    private func failure() -> StudioError {
        StudioError("Fehler im lokalen Speicher. \(String(cString:sqlite3_errmsg(db)))")
    }
    func batch(_ s: String) throws {
        lock.lock()
        defer { lock.unlock() }
        guard sqlite3_exec(db, s, nil, nil, nil) == SQLITE_OK else { throw failure() }
    }
    func transaction<T>(_ block: () throws -> T) throws -> T {
        lock.lock()
        defer { lock.unlock() }
        try batch("BEGIN IMMEDIATE")
        do {
            let result = try block()
            try batch("COMMIT")
            return result
        } catch {
            try? batch("ROLLBACK")
            throw error
        }
    }
    @discardableResult
    func run(_ sql: String, _ values: [Any] = []) throws -> Int {
        lock.lock()
        defer { lock.unlock() }
        let _: [Int] = try query(sql, values) { _ in 0 }
        return Int(sqlite3_changes(db))
    }
    func query<T>(_ sql: String, _ values: [Any] = [], _ decode: (Row) throws -> T) throws -> [T] {
        lock.lock()
        defer { lock.unlock() }
        var raw: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &raw, nil) == SQLITE_OK, let stmt = raw else { throw failure() }
        defer { sqlite3_finalize(stmt) }
        let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        try checkStudio(
            Int(sqlite3_bind_parameter_count(stmt)) == values.count, "Parameterzahl im Journal passt nicht.")
        for (index, v) in values.enumerated() {
            let code: Int32
            let i = Int32(index + 1)
            switch v {
            case let s as String: code = sqlite3_bind_text(stmt, i, s, -1, transient)
            case let n as Int: code = sqlite3_bind_int64(stmt, i, Int64(n))
            case let n as Int64: code = sqlite3_bind_int64(stmt, i, n)
            case let data as Data:
                code = data.withUnsafeBytes {
                    sqlite3_bind_blob64(stmt, i, $0.baseAddress, UInt64(data.count), transient)
                }
            default: throw StudioError("Unbekannter Datentyp im Journal.")
            }
            if code != SQLITE_OK { throw failure() }
        }
        var rows = [T]()
        while true {
            switch sqlite3_step(stmt) {
            case SQLITE_ROW: rows.append(try decode(Row(stmt: stmt)))
            case SQLITE_DONE: return rows
            default: throw failure()
            }
        }
    }
    struct Row {
        let stmt: OpaquePointer
        func str(_ col: Int32) -> String { sqlite3_column_text(stmt, col).map { String(cString: $0) } ?? "" }
        func num(_ col: Int32) -> Int64 { sqlite3_column_int64(stmt, col) }
        func n(_ col: Int32) -> Int { Int(num(col)) }
        func data(_ col: Int32) -> Data {
            guard let p = sqlite3_column_blob(stmt, col) else { return Data() }
            return Data(bytes: p, count: Int(sqlite3_column_bytes(stmt, col)))
        }
    }
}
