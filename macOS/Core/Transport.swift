import Foundation
import Security

enum Vault {
    static let service = "de.godmodeai.aufnahmestudio"
    private static func query(_ id: String) -> [String: Any] {
        var item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: id, kSecAttrService as String: service,
        ]
        if let group = Bundle.main.object(forInfoDictionaryKey: "StudioAccessGroup") as? String, !group.isEmpty {
            item[kSecUseDataProtectionKeychain as String] = true
            item[kSecAttrAccessGroup as String] = group
        }
        return item
    }
    static func get(_ id: String) throws -> String? {
        var q = query(id)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let code = SecItemCopyMatching(q as CFDictionary, &item)
        if code == errSecItemNotFound { return nil }
        guard code == errSecSuccess, let d = item as? Data, let s = String(data: d, encoding: .utf8) else {
            throw StudioError("Kein Zugriff auf den Schlüsselbund. (\(code))")
        }
        return s
    }
    static func set(_ id: String, _ token: String?) throws {
        let q = query(id)
        if let token {
            let fields =
                [
                    kSecValueData as String: Data(token.utf8),
                    kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
                ] as [String: Any]
            var code = SecItemUpdate(q as CFDictionary, fields as CFDictionary)
            if code == errSecItemNotFound {
                code = SecItemAdd(q.merging(fields) { _, n in n } as CFDictionary, nil)
            }
            try checkStudio(
                code == errSecSuccess, "Zugang konnte nicht im Schlüsselbund gesichert werden. (\(code))")
        } else {
            let code = SecItemDelete(q as CFDictionary)
            try checkStudio(
                code == errSecSuccess || code == errSecItemNotFound, "Zugang konnte nicht entfernt werden.")
        }
    }
    static func key(_ r: Studio) -> String { "studio." + Data(r.origin.utf8).sha256 + "." + r.id + "." + r.member }
}

struct HTTPFailure: LocalizedError {
    let code: Int, reason: String
    var errorDescription: String? { reason }
}
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) { completionHandler(nil) }
}
struct Service: Sendable {
    let origin: URL, token: String
    static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.httpShouldSetCookies = false
        c.urlCredentialStorage = nil
        c.urlCache = nil
        c.timeoutIntervalForRequest = 16
        c.timeoutIntervalForResource = 100
        return URLSession(configuration: c, delegate: NoRedirect(), delegateQueue: nil)
    }()
    static func validate(_ url: String) throws -> URL {
        guard let u = URL(string: url), let host = u.host, !host.isEmpty,
            u.scheme == "https" || (u.scheme == "http" && ["127.0.0.1", "localhost", "[::1]"].contains(host)),
            u.user == nil, u.password == nil, u.query == nil, u.fragment == nil, u.path == "" || u.path == "/",
            var c = URLComponents(url: u, resolvingAgainstBaseURL: false)
        else {
            throw StudioError(
                "Studio-Adresse als HTTPS-Ursprung eingeben. Lokal ist http://127.0.0.1 mit Port erlaubt.")
        }
        c.path = ""
        guard let valid = c.url else { throw StudioError("Ungültige Adresse.") }
        return valid
    }
    init(_ url: String, token: String = "") throws {
        self.origin = try Self.validate(url)
        self.token = token
    }
    func request(_ route: String, method: String = "GET", body: Data? = nil, headers: [String: String] = [:])
        async throws -> Data
    {
        var req = URLRequest(url: origin.appendingPathComponent("v1/" + route))
        req.httpMethod = method
        if !token.isEmpty { req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if let body {
            req.httpBody = body
            req.setValue(
                method == "POST" ? "application/json" : "application/octet-stream",
                forHTTPHeaderField: "Content-Type")
        }
        for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
        let (data, response) = try await Self.session.data(for: req)
        guard let http = response as? HTTPURLResponse else { throw StudioError("Ungültige Serverantwort.") }
        guard http.statusCode == 200 else {
            let msg = (try? JSONDecoder().decode([String: String].self, from: data))?["error"]
            throw HTTPFailure(
                code: http.statusCode, reason: msg ?? "Verbindung fehlgeschlagen (\(http.statusCode)).")
        }
        return data
    }
    func get<T: Decodable>(_ route: String) async throws -> T {
        try JSONDecoder().decode(T.self, from: await request(route))
    }
    func post<T: Decodable>(_ route: String, _ data: [String: Any]) async throws -> T {
        let payload = try JSONSerialization.data(withJSONObject: data)
        return try JSONDecoder().decode(T.self, from: await request(route, method: "POST", body: payload))
    }
    func push(_ id: String, _ p: Part, _ data: Data) async throws {
        struct Receipt: Decodable { let seq: Int, bytes: Int, sha: String }
        let result = try await request(
            "chunks/\(id)/\(p.track.rawValue)/\(p.seq)", method: "PUT", body: data,
            headers: [
                "X-Offset": String(p.pos), "X-Time-Us": String(p.atUs), "X-Duration-Us": String(p.durationUs),
                "X-Format": p.format, "X-SHA256": p.sha,
            ])
        let a = try JSONDecoder().decode(Receipt.self, from: result)
        try checkStudio(
            a.seq == p.seq && a.bytes == p.size && a.sha == p.sha,
            "Die Quittung passt nicht zum gesendeten Abschnitt.")
    }
}

struct Invite: Sendable {
    let origin: String, room: String, secret: String
    init(_ url: URL) throws {
        guard var c = URLComponents(url: url, resolvingAgainstBaseURL: false),
            let hash = c.fragment, hash.hasPrefix("invite=")
        else { throw StudioError("Kein gültiger Einladungslink.") }
        let fields = hash.dropFirst(7).split(separator: ".", omittingEmptySubsequences: false)
        guard fields.count == 2, UUID(uuidString: String(fields[0])) != nil,
            fields[1].count == 43,
            fields[1].allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") })
        else { throw StudioError("Unvollständige Einladung.") }
        room = String(fields[0])
        secret = String(fields[1])
        c.fragment = nil
        if ["aufnahmestudio", "aufnahmestudio-fm", "riversidefm"].contains(c.scheme), c.host == "studio",
            c.path == "/join", let base = c.queryItems?.first(where: { $0.name == "origin" })?.value
        {
            origin = try Service.validate(base).absoluteString
        } else {
            origin = try Service.validate(c.string ?? "").absoluteString
        }
    }
    static func web(_ studio: Studio, invite: String) -> String {
        studio.origin + "/#invite=" + studio.id + "." + invite
    }
}
