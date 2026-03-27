# Luma iOS API Reference

Complete API documentation for building a native iOS client for Luma — a chat app where users sign in with Google, get a personal AI container, and chat via credits.

**Base URL**: `https://api.luma.om`

---

## Authentication

Auth uses **Bearer token**. The iOS app obtains a Google ID token via the native Google Sign-In SDK, exchanges it for a Luma session token, and includes that token in all subsequent requests.

**No browser redirects. No cookies. Fully native.**

### Auth Flow

1. User taps "Sign in with Google" → Google Sign-In SDK presents native UI
2. SDK returns a Google ID token
3. App sends `POST /api/auth/google/token` with the ID token
4. API verifies the token with Google, creates/updates the user, returns a `session_token`
5. App stores the token securely in Keychain
6. All subsequent requests include `Authorization: Bearer <session_token>`

### Setup: Google Sign-In SDK

Add to your project via SPM:
```
https://github.com/google/GoogleSignIn-iOS
```

Configure in `AppDelegate` or `@main App`:
```swift
import GoogleSignIn

// In your App init or AppDelegate
GIDSignIn.sharedInstance.configuration = GIDConfiguration(
    clientID: "YOUR_GOOGLE_IOS_CLIENT_ID"
)
```

You will need a **Google OAuth iOS Client ID** from the Google Cloud Console (same project as the web app, but create an iOS credential type).

### Request Authentication

Every authenticated request must include:
```
Authorization: Bearer <session_token>
```

Example:
```swift
var request = URLRequest(url: URL(string: "\(baseURL)/api/auth/me")!)
request.setValue("Bearer \(sessionToken)", forHTTPHeaderField: "Authorization")
```

---

## Endpoints

### Health Check

```
GET /api/health
```

**Auth required**: No

**Response** `200`:
```json
{ "ok": true }
```

---

### Auth

#### Exchange Google ID Token for Session

```
POST /api/auth/google/token
Content-Type: application/json
```

**Auth required**: No

**Request body**:
```json
{
  "id_token": "eyJhbGciOiJSUzI1NiIs..."
}
```

The `id_token` comes from the Google Sign-In SDK after the user authenticates.

**Response** `200`:
```json
{
  "session_token": "a1b2c3d4e5f6..."
}
```

Store `session_token` in the iOS Keychain. Use it as `Authorization: Bearer <session_token>` for all authenticated requests.

**Error** `400`:
```json
{ "error": "id_token is required" }
```

**Error** `401`:
```json
{ "error": "Invalid Google ID token" }
```

#### Swift Example: Sign In

```swift
import GoogleSignIn

func signIn(presenting: UIViewController) async throws -> String {
    let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: presenting)
    guard let idToken = result.user.idToken?.tokenString else {
        throw AuthError.noIdToken
    }

    var request = URLRequest(url: URL(string: "\(baseURL)/api/auth/google/token")!)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONEncoder().encode(["id_token": idToken])

    let (data, response) = try await URLSession.shared.data(for: request)
    guard let httpResponse = response as? HTTPURLResponse, httpResponse.statusCode == 200 else {
        throw AuthError.tokenExchangeFailed
    }

    let body = try JSONDecoder().decode(TokenResponse.self, from: data)
    // Store in Keychain
    KeychainHelper.save(key: "session_token", value: body.sessionToken)
    return body.sessionToken
}

struct TokenResponse: Codable {
    let sessionToken: String
    enum CodingKeys: String, CodingKey {
        case sessionToken = "session_token"
    }
}
```

---

#### Get Current User

```
GET /api/auth/me
```

**Auth required**: Yes

**Response** `200`:
```json
{
  "id": "uuid-string",
  "email": "user@gmail.com",
  "name": "John Doe",
  "avatar_url": "https://lh3.googleusercontent.com/...",
  "credits": 975,
  "is_admin": false,
  "is_subscribed": false,
  "subdomain": "khalifa"
}
```

**Error** `401`:
```json
{ "error": "Not authenticated" }
```

Use this on app launch to check if the stored session token is still valid. If 401, clear Keychain and show login.

---

#### Logout

```
POST /api/auth/logout
```

**Auth required**: Yes

**Response** `200`:
```json
{ "ok": true }
```

Invalidates the session server-side. After this call, delete the `session_token` from Keychain.

---

#### Delete Account Permanently

```
POST /api/auth/delete-permanent
```

**Auth required**: Yes

**Response** `200`:
```json
{ "ok": true }
```

Removes all user data (sessions, container, credit history) but keeps the user row to prevent re-signup credit farming. The Docker container is destroyed in the background.

---

### Container Provisioning

Each user gets a personal AI container. The container must be provisioned and ready before chatting. Provisioning can take 5-60 seconds on first use.

#### Get Container Status

```
GET /api/chat/status
```

**Auth required**: Yes

**Response** `200` — No container exists yet:
```json
{
  "provisioned": false,
  "ready": false,
  "phase": "not-created"
}
```

**Response** `200` — Container starting:
```json
{
  "provisioned": true,
  "ready": false,
  "phase": "starting",
  "reason": "connection refused",
  "status": "running",
  "since": "2026-02-20T12:00:00.000Z"
}
```

**Response** `200` — Container ready:
```json
{
  "provisioned": true,
  "ready": true,
  "phase": "ready",
  "status": "running",
  "since": "2026-02-20T12:00:00.000Z"
}
```

Possible `phase` values: `"not-created"`, `"queued"`, `"provisioning"`, `"starting"`, `"ready"`

---

#### Provision Container

```
POST /api/chat/provision
```

**Auth required**: Yes

**Rate limit**: 60 requests/minute

This is the main endpoint to ensure the user has a ready container. Call it, then poll if not ready.

**Response** `200` — Ready immediately:
```json
{
  "ready": true,
  "phase": "ready"
}
```

**Response** `202` — Still starting (poll again after `retryAfter` seconds):
```json
{
  "ready": false,
  "phase": "starting",
  "retryAfter": 2
}
```

**Response** `202` — Queued for creation:
```json
{
  "ready": false,
  "phase": "provisioning",
  "retryAfter": 2,
  "jobId": "provision-uuid"
}
```

**Error** `503`:
```json
{ "error": "Failed to provision instance. Please try again." }
```

#### Swift Example: Provisioning Loop

```swift
func provisionContainer() async throws {
    let maxAttempts = 45  // ~90 seconds with 2s intervals
    for _ in 0..<maxAttempts {
        var request = URLRequest(url: URL(string: "\(baseURL)/api/chat/provision")!)
        request.httpMethod = "POST"
        request.setValue("Bearer \(sessionToken)", forHTTPHeaderField: "Authorization")

        let (data, response) = try await URLSession.shared.data(for: request)
        let httpResponse = response as! HTTPURLResponse

        if httpResponse.statusCode == 200 || httpResponse.statusCode == 202 {
            let body = try JSONDecoder().decode(ProvisionResponse.self, from: data)
            if body.ready { return }  // Container is ready
            try await Task.sleep(for: .seconds(body.retryAfter ?? 2))
        } else {
            throw ProvisionError.failed
        }
    }
    throw ProvisionError.timeout
}

struct ProvisionResponse: Codable {
    let ready: Bool
    let phase: String
    let retryAfter: Int?
}
```

---

### Chat

#### Send Message (Non-Streaming)

```
POST /api/chat
Content-Type: application/json
```

**Auth required**: Yes

**Rate limit**: 15 requests/minute (per user)

**Request body**:
```json
{
  "messages": [
    { "role": "user", "content": "Hello, how are you?" }
  ]
}
```

The `messages` array contains the full conversation history. Each message has:
- `role`: `"user"` or `"assistant"`
- `content`: string

Always send the full conversation (not just the latest message) so the AI has context.

**Response** `200`:
```json
{
  "content": "I'm doing well! How can I help you today?",
  "credits": 975
}
```

- `content`: the AI's response text
- `credits`: user's remaining token balance after deduction (integer)

**Error** `400`:
```json
{ "error": "messages array is required" }
```

**Error** `402`:
```json
{ "error": "Insufficient credits" }
```

**Error** `503` — Container not ready:
```json
{ "error": "Not provisioned", "retryAfter": 3 }
```
```json
{ "error": "Still starting", "retryAfter": 3 }
```

**Error** `502` / `504` — AI backend issues:
```json
{ "error": "AI service temporarily unavailable. Please try again." }
```
```json
{ "error": "AI response timed out. Please try again with a shorter message." }
```

---

#### Send Message (Streaming via SSE)

```
POST /api/chat/stream
Content-Type: application/json
```

**Auth required**: Yes

**Rate limit**: 15 requests/minute (per user)

**Request body** (same as non-streaming):
```json
{
  "messages": [
    { "role": "user", "content": "Tell me a story" }
  ]
}
```

**Response**: Server-Sent Events (SSE) stream with `Content-Type: text/event-stream`

Each SSE event is a `data:` line containing JSON. Event types:

**Chunk** — incremental text delta (arrives many times):
```
data: {"type":"chunk","delta":"Once upon"}

data: {"type":"chunk","delta":" a time..."}
```

**Done** — final event with full content and credits:
```
data: {"type":"done","content":"Once upon a time...","credits":975}
```

**Error** — something went wrong mid-stream:
```
data: {"type":"error","error":"AI response timed out. Please try again with a shorter message.","code":"TIMEOUT"}
```

Possible error `code` values (optional field — may be absent for generic errors):
- `"RATE_LIMITED"` — upstream AI provider is busy, retry after a short delay
- `"TIMEOUT"` — AI response took too long
- `"UNREACHABLE"` — user's AI container is not reachable

**Keep-alive** — sent every 15 seconds to prevent timeout (ignore these):
```
: keep-alive
```

Events are separated by `\n\n`. The stream ends when the connection closes.

#### Swift Example: SSE Streaming

```swift
func streamChat(messages: [[String: String]]) -> AsyncThrowingStream<ChatEvent, Error> {
    AsyncThrowingStream { continuation in
        Task {
            var request = URLRequest(url: URL(string: "\(baseURL)/api/chat/stream")!)
            request.httpMethod = "POST"
            request.setValue("Bearer \(sessionToken)", forHTTPHeaderField: "Authorization")
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.timeoutInterval = 120
            request.httpBody = try JSONSerialization.data(
                withJSONObject: ["messages": messages]
            )

            let (bytes, response) = try await URLSession.shared.bytes(for: request)
            guard let httpResponse = response as? HTTPURLResponse,
                  httpResponse.statusCode == 200 else {
                continuation.finish(throwing: ChatError.requestFailed)
                return
            }

            for try await line in bytes.lines {
                guard line.hasPrefix("data: ") else { continue }
                let json = String(line.dropFirst(6))
                guard let data = json.data(using: .utf8),
                      let event = try? JSONDecoder().decode(SSEEvent.self, from: data) else {
                    continue
                }

                switch event.type {
                case "chunk":
                    if let delta = event.delta {
                        continuation.yield(.chunk(delta))
                    }
                case "done":
                    if let content = event.content, let credits = event.credits {
                        continuation.yield(.done(content: content, credits: credits))
                    }
                    continuation.finish()
                    return
                case "error":
                    continuation.finish(throwing: ChatError.serverError(event.error ?? "Unknown"))
                    return
                default:
                    break
                }
            }
            continuation.finish()
        }
    }
}

struct SSEEvent: Codable {
    let type: String
    let delta: String?
    let content: String?
    let credits: Int?
    let error: String?
}

enum ChatEvent {
    case chunk(String)
    case done(content: String, credits: Int)
}
```

---

### Pending Response Recovery

If the user navigates away or the app is backgrounded during an AI stream, the server continues processing and saves the response for later retrieval. The iOS app should check for pending responses on `viewDidAppear` / `onAppear`.

#### Check for Pending Response

```
GET /api/chat/pending
```

**Auth required**: Yes

**Response** `200` — no pending response:
```json
{ "pending": false }
```

**Response** `200` — stream still in progress:
```json
{
  "pending": true,
  "id": "uuid",
  "status": "streaming",
  "userMessage": "Tell me a story",
  "content": "",
  "tokensUsed": null,
  "credits": null,
  "error": null
}
```

**Response** `200` — completed (ready for pickup):
```json
{
  "pending": true,
  "id": "uuid",
  "status": "completed",
  "userMessage": "Tell me a story",
  "content": "Once upon a time...",
  "tokensUsed": 150,
  "credits": 850,
  "error": null
}
```

**Response** `200` — failed:
```json
{
  "pending": true,
  "id": "uuid",
  "status": "failed",
  "userMessage": "Tell me a story",
  "content": "",
  "tokensUsed": null,
  "credits": null,
  "error": "AI response timed out"
}
```

Possible `status` values: `"streaming"`, `"completed"`, `"failed"`

---

#### Acknowledge Pending Response

```
POST /api/chat/pending/ack
Content-Type: application/json
```

**Auth required**: Yes

**Request body**:
```json
{ "id": "uuid" }
```

**Response** `200`:
```json
{ "ok": true }
```

Deletes the pending response after the client has consumed it. Always call this after processing a completed or failed pending response.

---

#### Swift Example: Pending Response Recovery

```swift
struct PendingResponse: Codable {
    let pending: Bool
    let id: String?
    let status: String?
    let userMessage: String?
    let content: String?
    let tokensUsed: Int?
    let credits: Int?
    let error: String?
}

extension LumaAPI {
    func checkPending() async throws -> PendingResponse {
        let request = authenticatedRequest(url: "/api/chat/pending")
        let (data, _) = try await URLSession.shared.data(for: request)
        return try JSONDecoder().decode(PendingResponse.self, from: data)
    }

    func ackPending(id: String) async throws {
        var request = authenticatedRequest(url: "/api/chat/pending/ack", method: "POST")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["id": id])
        let _ = try await URLSession.shared.data(for: request)
    }
}
```

#### iOS Recovery Flow

```
1. On viewDidAppear / onAppear → GET /api/chat/pending
2. If status == "streaming" → show "Completing previous response..." indicator, poll every 2s
3. If status == "completed" → append userMessage + content to conversation, update credits, POST /api/chat/pending/ack
4. If status == "failed" → POST /api/chat/pending/ack, optionally show error
5. If pending == false → nothing to do
```

---

### Credits

#### Get Credit Balance

```
GET /api/credits/balance
```

**Auth required**: Yes

**Response** `200`:
```json
{ "credits": 975 }
```

---

#### Get Transaction History

```
GET /api/credits/transactions?limit=50&offset=0
```

**Auth required**: Yes

**Query parameters**:
- `limit` (optional, default 50, max 100)
- `offset` (optional, default 0)

**Response** `200`:
```json
{
  "transactions": [
    {
      "id": "uuid",
      "amount": -25,
      "balance_after": 975,
      "description": "Chat message (25 tokens)",
      "created_at": "2026-02-20T12:05:00.000Z"
    }
  ]
}
```

- Negative `amount` = tokens spent
- Positive `amount` = tokens added (admin adjustment or purchase)

---

#### Admin: Adjust Credits

```
POST /api/admin/credits
Content-Type: application/json
```

**Auth required**: Yes (admin only)

**Request body**:
```json
{
  "user_id": "uuid",
  "amount": 500,
  "description": "Bonus credits"
}
```

- `amount`: non-zero integer between -10000 and 10000

**Response** `200`:
```json
{ "credits": 1500 }
```

**Error** `403`:
```json
{ "error": "Admin only" }
```

---

### Website (Subdomain Hosting)

Subscribed users can claim a subdomain (e.g. `khalifa.luma.om`) and publish a website from their AI container. The AI writes files to `~/site/` inside the container, which are served publicly at the claimed subdomain.

**Flow**: User claims subdomain in Settings → asks AI to build a site → AI writes files to `~/site/` → site is live at `subdomain.luma.om`.

#### Get Current Subdomain

```
GET /api/site/subdomain
```

**Auth required**: Yes

**Response** `200` — subdomain set:
```json
{ "subdomain": "khalifa" }
```

**Response** `200` — no subdomain:
```json
{ "subdomain": null }
```

---

#### Claim or Change Subdomain

```
PUT /api/site/subdomain
Content-Type: application/json
```

**Auth required**: Yes (subscribed users only)

**Request body**:
```json
{ "subdomain": "khalifa" }
```

**Validation rules**:
- Minimum 3 characters, max 63
- Lowercase letters, numbers, and hyphens only
- Must start and end with a letter or number
- Reserved words are blocked: `api`, `www`, `mail`, `admin`, `app`, `chat`, `login`, `static`, `cdn`, `status`, `ns1`, `ns2`

**Response** `200`:
```json
{ "subdomain": "khalifa" }
```

**Error** `400`:
```json
{ "error": "Subdomain must be at least 3 characters" }
```
```json
{ "error": "Subdomain may only contain lowercase letters, numbers, and hyphens" }
```
```json
{ "error": "This subdomain is reserved" }
```

**Error** `403` — not subscribed:
```json
{ "error": "Upgrade to Premium to claim a subdomain" }
```

**Error** `409` — already taken:
```json
{ "error": "This subdomain is already taken" }
```

---

#### Release Subdomain

```
DELETE /api/site/subdomain
```

**Auth required**: Yes

**Response** `200`:
```json
{ "subdomain": null }
```

---

#### Swift Example: Subdomain Management

```swift
// MARK: - Models

struct SubdomainResponse: Codable {
    let subdomain: String?
}

// MARK: - API Methods

extension LumaAPI {
    func getSubdomain() async throws -> String? {
        let request = authenticatedRequest(url: "/api/site/subdomain")
        let (data, _) = try await URLSession.shared.data(for: request)
        let response = try JSONDecoder().decode(SubdomainResponse.self, from: data)
        return response.subdomain
    }

    func setSubdomain(_ subdomain: String) async throws -> String? {
        var request = authenticatedRequest(url: "/api/site/subdomain", method: "PUT")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["subdomain": subdomain])

        let (data, response) = try await URLSession.shared.data(for: request)
        let httpResponse = response as! HTTPURLResponse

        if httpResponse.statusCode == 200 {
            let result = try JSONDecoder().decode(SubdomainResponse.self, from: data)
            return result.subdomain
        }

        let error = try JSONDecoder().decode(ErrorResponse.self, from: data)
        throw LumaError.api(error.error, statusCode: httpResponse.statusCode)
    }

    func releaseSubdomain() async throws {
        let request = authenticatedRequest(url: "/api/site/subdomain", method: "DELETE")
        let _ = try await URLSession.shared.data(for: request)
    }
}
```

#### iOS UI Flow: Website Settings

```
1. GET /api/auth/me → check is_subscribed
2. If not subscribed → show locked card: "Upgrade to Premium to get your own website"
3. If subscribed → GET /api/site/subdomain to load current subdomain
4. Show input field with ".luma.om" suffix
5. On Save → PUT /api/site/subdomain with the chosen name
6. Handle errors: 400 (validation), 403 (not subscribed), 409 (taken)
7. On success → show live link: "khalifa.luma.om"
8. Release button → DELETE /api/site/subdomain
9. Hint text: "Ask your AI to build a website — it writes files to ~/site/"
```

---

## Rate Limiting

| Endpoint | Limit |
|----------|-------|
| Global default | 200 req/min per IP |
| `POST /api/chat/provision` | 60 req/min per IP |
| `POST /api/chat` | 15 req/min per user |
| `POST /api/chat/stream` | 15 req/min per user |

When rate limited, the API returns:

**Status** `429`:
```json
{ "error": "Too many requests" }
```

With a `Retry-After` header (seconds). Respect this header before retrying.

---

## Error Response Format

All errors follow the same shape:

```json
{ "error": "Human-readable error message" }
```

Some errors include extra fields:
```json
{ "error": "Still starting", "retryAfter": 3 }
```

### HTTP Status Code Reference

| Code | Meaning |
|------|---------|
| `200` | Success |
| `202` | Accepted — operation in progress, poll again |
| `400` | Bad request (missing/invalid input) |
| `401` | Not authenticated (no valid session / token expired) |
| `402` | Insufficient credits |
| `403` | Forbidden (not admin, invalid token) |
| `429` | Rate limited — wait and retry |
| `502` | AI backend error |
| `503` | Container not ready — retry after delay |
| `504` | AI response timed out |

---

## Recommended iOS App Architecture

### Networking Layer

```swift
class LumaAPI {
    let baseURL: String
    private var sessionToken: String?

    init(baseURL: String = "https://api.luma.om") {
        self.baseURL = baseURL
        self.sessionToken = KeychainHelper.load(key: "session_token")
    }

    func authenticatedRequest(url: String, method: String = "GET") -> URLRequest {
        var request = URLRequest(url: URL(string: "\(baseURL)\(url)")!)
        request.httpMethod = method
        if let token = sessionToken {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    func setSession(_ token: String) {
        sessionToken = token
        KeychainHelper.save(key: "session_token", value: token)
    }

    func clearSession() {
        sessionToken = nil
        KeychainHelper.delete(key: "session_token")
    }
}
```

### App Launch Flow

```
1. Load session_token from Keychain
2. GET /api/auth/me with Bearer token
3. If 200 → user is logged in, go to chat
4. If 401 → clear Keychain, show login screen
```

### Login Flow

```
1. Trigger GIDSignIn.sharedInstance.signIn(withPresenting:)
2. On success, get idToken from result.user.idToken.tokenString
3. POST /api/auth/google/token with { "id_token": idToken }
4. Store returned session_token in Keychain
5. GET /api/auth/me to fetch user profile
6. Navigate to chat screen
```

### Chat Screen Load

```
1. GET /api/chat/status
2. If ready → enable chat input
3. If not ready → POST /api/chat/provision in a polling loop
4. Show provisioning progress with phase info
5. Once ready → enable chat input
```

### Sending a Message

```
1. Add user message to local conversation array
2. POST /api/chat/stream with full messages array + Bearer token
3. Parse SSE chunks via URLSession bytes API, append deltas in real-time
4. On "done" event → update credits display
5. On error → show error message, allow retry
```

### Session Management

```
- On any 401 response → clear Keychain, navigate to login
- Store conversation history locally (the API is stateless for chat history)
- Credits are returned with every chat response — update the UI accordingly
- Session tokens expire after 7 days → user re-authenticates via Google Sign-In
```

---

## Important Notes for iOS Development

1. **No browser/WebView required.** The entire auth flow uses the native Google Sign-In SDK and direct API calls. No `ASWebAuthenticationSession`, no `SFSafariViewController`, no `WKWebView`.

2. **Store tokens in Keychain**, not `UserDefaults`. The session token grants full account access.

3. **Chat history is NOT stored server-side.** The iOS app must maintain the conversation array locally and send the full history with each request. Use Core Data, SwiftData, or local JSON files.

4. **Credits**: Each message costs tokens based on AI response length. Users start with 1000 tokens (~5 messages). Always check the returned `credits` value (integer) and warn the user when low.

5. **Container lifecycle**: Containers for free users are reaped after 24 hours of inactivity. Subscribed users' containers persist indefinitely. After reaping, the next chat will trigger re-provisioning (5-60s wait). The app should handle this gracefully.

6. **The `is_subscribed` field** on the user object indicates subscription status. Use this to show/hide subscription-related UI (including website hosting).

7. **The `subdomain` field** on the user object is `null` if no subdomain is claimed, or a string like `"khalifa"` if set. The full URL is `http://{subdomain}.luma.om`. Only subscribed users can claim subdomains.

8. **All timestamps** are ISO 8601 format in UTC (e.g. `"2026-02-20T12:00:00.000Z"`).

9. **Avatar URLs** are Google profile picture URLs. They may be empty strings for deleted accounts.

10. **The `session_token`** expires after 7 days. After expiry, all requests return 401 and the user must re-authenticate via Google Sign-In (seamless if the user is still signed into Google on the device).

11. **Google iOS Client ID**: You need a separate OAuth 2.0 Client ID of type "iOS" in the Google Cloud Console (same project). The server-side `GOOGLE_CLIENT_ID` must match the **web** client ID, but the iOS SDK uses the **iOS** client ID. Google's ID tokens contain the `aud` field set to your iOS client ID — if the server validates `aud` against the web client ID, you'll need to update the server to also accept the iOS client ID (see note below).

### Server Config: Accepting iOS Client ID

The `POST /api/auth/google/token` endpoint verifies `aud` matches `GOOGLE_CLIENT_ID`. If your iOS client ID differs from the web client ID, set the env var `GOOGLE_IOS_CLIENT_ID` or update the token endpoint to accept both.
