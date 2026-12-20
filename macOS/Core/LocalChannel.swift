import Darwin
import Foundation

// Same-user control channel. The app checks explicit, per-session consent again
// for every mutation. No URL can directly mute, capture or open the microphone.
enum LocalChannel {
    static func address(_ fn: (UnsafePointer<sockaddr>, socklen_t) -> Int32) throws -> Int32 {
        let path = try directory().appendingPathComponent("control.sock").path
        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        addr.sun_len = UInt8(MemoryLayout<sockaddr_un>.stride)
        let bytes = Array(path.utf8) + [UInt8(0)]
        try checkStudio(
            bytes.count <= MemoryLayout.size(ofValue: addr.sun_path), "Pfad des Steuerkanals ist zu lang.")
        withUnsafeMutableBytes(of: &addr.sun_path) { $0.copyBytes(from: bytes) }
        let length = socklen_t(MemoryLayout<sockaddr_un>.size)
        return withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { fn($0, length) }
        }
    }
    static func directory() throws -> URL {
        var suffix = ""
        #if DEBUG
        if let location = ProcessInfo.processInfo.environment["STUDIO_TEST_ROOT"], location.contains("studio-"),
            location.hasPrefix("/")
        {
            suffix = "-" + Data(location.utf8).sha256.prefix(10)
        }
        #endif
        let dir = URL(fileURLWithPath: "/tmp/aufnahmestudio-\(getuid())\(suffix)", isDirectory: true)
        if mkdir(dir.path, 0o700) != 0 && errno != EEXIST { throw StudioError("Privates Steuerverzeichnis fehlt.") }
        var info = stat()
        try checkStudio(
            lstat(dir.path, &info) == 0 && (info.st_mode & S_IFMT) == S_IFDIR && info.st_uid == getuid()
                && (info.st_mode & 0o077) == 0, "Ungültiges Steuerverzeichnis.")
        return dir
    }
    static func validate(_ fd: Int32) throws {
        var uid: uid_t = 0
        var gid: gid_t = 0
        try checkStudio(getpeereid(fd, &uid, &gid) == 0 && uid == getuid(), "Fremder Steuerzugang.")
        var one: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout.size(ofValue: one)))
        var timeout = timeval(tv_sec: 5, tv_usec: 0)
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout.size(ofValue: timeout)))
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &timeout, socklen_t(MemoryLayout.size(ofValue: timeout)))
    }
    static func send(_ line: String, to fd: Int32) throws {
        let bytes = Array((line.replacingOccurrences(of: "\n", with: " ") + "\n").utf8)
        try checkStudio(Darwin.write(fd, bytes, bytes.count) == bytes.count, "Steuerung nicht erreichbar.")
    }
    static func receive(_ fd: Int32) throws -> String {
        var data = [UInt8]()
        for _ in 0..<2048 {
            var c: UInt8 = 0
            guard Darwin.read(fd, &c, 1) == 1 else { break }
            if c == 10 { return String(decoding: data, as: UTF8.self) }
            data.append(c)
        }
        throw StudioError("Zeitüberschreitung der Studio-Steuerung.")
    }
    static func ask(_ command: String) throws -> String {
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        defer { close(fd) }
        let rc = try address { Darwin.connect(fd, $0, $1) }
        try checkStudio(rc == 0, "Öffne zuerst AufnahmeStudio.")
        try validate(fd)
        try send(command, to: fd)
        return try receive(fd)
    }
}
final class LocalControl {
    private let source: DispatchSourceRead
    private let ownership: Int32
    init(_ handler: @escaping @MainActor (String) async throws -> String) throws {
        let dir = try LocalChannel.directory()
        let lock = Darwin.open(dir.appendingPathComponent("instance.lock").path, O_CREAT | O_RDWR, 0o600)
        guard lock >= 0, flock(lock, LOCK_EX | LOCK_NB) == 0 else {
            if lock >= 0 { close(lock) }
            throw StudioError("AufnahmeStudio läuft schon in diesem Benutzerkonto.")
        }
        ownership = lock
        let sock = dir.appendingPathComponent("control.sock")
        unlink(sock.path)
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        let rc = try LocalChannel.address { Darwin.bind(fd, $0, $1) }
        guard rc == 0, listen(fd, 8) == 0 else {
            close(fd)
            close(lock)
            throw StudioError("Der Steuerkanal ist nicht erreichbar.")
        }
        _ = fcntl(fd, F_SETFL, O_NONBLOCK)
        let channel = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .global(qos: .userInitiated))
        channel.setEventHandler {
            let client = accept(fd, nil, nil)
            guard client >= 0 else { return }
            _ = fcntl(client, F_SETFL, 0)
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    try LocalChannel.validate(client)
                    let cmd = try LocalChannel.receive(client)
                    Task {
                        defer { close(client) }
                        do {
                            let result = try await handler(cmd)
                            try LocalChannel.send("OK " + result, to: client)
                        } catch { try? LocalChannel.send("FEHLER " + error.localizedDescription, to: client) }
                    }
                } catch { close(client) }
            }
        }
        channel.setCancelHandler {
            close(fd)
            unlink(sock.path)
            close(lock)
        }
        source = channel
        source.resume()
    }
    deinit { source.cancel() }
}
