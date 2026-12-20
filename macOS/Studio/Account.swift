import AppKit
import AuthenticationServices
import CryptoKit
import Foundation

struct Plan: Decodable {
    let host: Bool
    let flags: [String]
    let plan: String
}
struct ServiceInfo: Decodable {
    struct Provider: Decodable {
        let issuer: String, client: String, authorization: String, callback: String
    }
    let oidc: Provider?
}

@MainActor final class SignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        NSApp.keyWindow ?? NSApp.windows.first ?? ASPresentationAnchor()
    }
    func login(_ service: Service) async throws -> String {
        let info: ServiceInfo = try await service.get("config")
        guard let cfg = info.oidc, let issuer = URL(string: cfg.issuer), issuer.scheme == "https",
            var url = URLComponents(string: cfg.authorization), url.scheme == "https",
            url.user == nil, url.password == nil, let domain = url.host,
            cfg.callback == "de.godmodeai.aufnahmestudio:/oauth"
        else {
            throw StudioError("Dieser Dienst bietet keine konfigurierte SSO-Anmeldung über HTTPS an.")
        }
        let dialog = NSAlert()
        dialog.messageText = "Bei \(domain) anmelden?"
        dialog.informativeText =
            "Für den Dienst \(service.origin.absoluteString) öffnet sich die Anmeldung von \(issuer.host ?? domain). Der Dienst erhält einen Anmeldecode, um deinen Zugang zu prüfen."
        dialog.addButton(withTitle: "Anmelden")
        dialog.addButton(withTitle: "Abbrechen")
        guard dialog.runModal() == .alertFirstButtonReturn else { throw CancellationError() }
        func random() -> String { SymmetricKey(size: .bits256).withUnsafeBytes { Data($0).base64url } }
        let state = random()
        let nonce = random()
        let verifier = random()
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64url
        url.queryItems = [
            "client_id": cfg.client, "response_type": "code", "redirect_uri": cfg.callback,
            "scope": "openid profile", "state": state, "nonce": nonce, "code_challenge": challenge,
            "code_challenge_method": "S256",
        ].map { URLQueryItem(name: $0.key, value: $0.value) }
        guard let target = url.url else { throw StudioError("Ungültige Adresse des Anmeldedienstes.") }
        let callback: URL = try await withCheckedThrowingContinuation { reply in
            let auth = ASWebAuthenticationSession(url: target, callbackURLScheme: "de.godmodeai.aufnahmestudio") {
                u, error in
                if let u {
                    reply.resume(returning: u)
                } else {
                    reply.resume(throwing: error ?? CancellationError())
                }
            }
            session = auth
            auth.presentationContextProvider = self
            if !auth.start() { reply.resume(throwing: StudioError("Anmeldung konnte nicht gestartet werden.")) }
        }
        session = nil
        let query = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        guard callback.scheme == "de.godmodeai.aufnahmestudio", callback.host == nil, callback.path == "/oauth",
            query.filter({ $0.name == "state" }).map(\.value) == [state],
            query.filter({ $0.name == "code" }).count == 1,
            let code = query.first(where: { $0.name == "code" })?.value
        else {
            throw StudioError("Die Anmeldung wurde abgebrochen oder die Antwort gehört nicht zu diesem Fenster.")
        }
        struct Ticket: Decodable { let token: String }
        let result: Ticket = try await service.post("login", ["code": code, "verifier": verifier, "nonce": nonce])
        return result.token
    }
}
