# codex-phone agent instructions

This is an unofficial fork of `SunS1eep1ng/codex-phone` providing a self-hosted Windows/Android companion for **existing native Codex Desktop conversations**. Read README.md, `docs/project.md`, `docs/architecture.md` and `docs/setup.md` before installation or setup work.

## Documentation layout

- Keep only four documents under `docs/`: `project.md` (goals/status), `roadmap.md` (plans/decisions), `architecture.md` (architecture constraints), and `setup.md` (Chinese agent-facing deployment guide).
- Do not add handoff notes, per-version plans, changelogs, compatibility logs, or duplicate troubleshooting guides to `docs/`. Put release, signing, security and maintenance constraints in this file.

## Installation requests

- Run setup/doctor before making changes. Use the CLI's JSON results; distinguish relay availability from a successful native `thread/list`.
- Keep runtime state outside this checkout. Generate credentials per installation; never reuse example IDs, a maintainer endpoint, or another user's secrets.
- Reuse the user's installed desktop app and logged-in account. Never copy OpenAI authentication files to a phone, relay, issue, or this repository. Never substitute a standalone Codex CLI conversation or another model provider.
- Account authorization, phone installation/pairing, and normal desktop exit are human actions. Prepare and test the concrete configuration first, then explain exactly what the user needs to do. Prefer Cloudflare device authorization; expired codes must be replaced, not retried indefinitely.
- Do not force-close Desktop, kill a foreign port owner, change system DNS/proxy, disable TLS checks, buy a domain, or upgrade a paid service. Optional process-local proxy configuration is supported.
- Unsupported Desktop internals require a compatibility diagnosis. Do not invent a private API or blindly patch the installed application/upstream bundles.
- Custom HTTPS endpoints must forward to our authenticated gateway and support WebSockets. Test unauthenticated rejection even when a reverse proxy rewrites Host to localhost.
- A repeated setup is an upgrade/repair of the same installation: preserve identities, authorized phones and customized settings. Uninstall removes only owned local resources and conditionally restores shortcuts; cloud deletion is a separate explicit action.

## Development requests

- Default tests use temporary state and mocks. Never point them at an existing deployment, rotate real pairing codes, revoke real phones, or stop real tunnels.
- Native/phone acceptance is opt-in and its tested versions must be recorded honestly. Source/build checks do not prove a phone installed or connected.
- Keep upstream provenance and MIT notices. Do not commit official Desktop binaries, extracted app code, runtime data, logs, signed APKs, signing keys, or generated cloud account configuration.
- Run `npm run build`, `npm test` and the relevant Windows/Android checks (`npm run test:panel`, `npm run build:panel`). Do not add file-whitelist manifests or publish-audit gates to normal development. Use Conventional Commits (English summary), no Co-Authored-By trailer.
- For maintainer-requested changes, commit locally after checks pass. Do not push, publish a release, or deploy live changes unless the user explicitly asks.
- Preserve the working private deployment when developing or testing another instance. Use a separate state root, process identity and adapter namespace.

## Release and signing constraints

Release publication and live deployment are separate tasks and require explicit user instruction.

1. On a clean Windows checkout run `npm ci`, `npm run build`, `npm run test:panel`, `npm test` and `npm run build:setup`. With Android SDK platform 35 and build-tools 35.0.0 installed, run `npm run build:android` (or `-- --panel-qr` for the JVM QR check). CI only builds unsigned APKs and never holds signing or cloud credentials.
2. Keep upstream provenance and MIT notices (`licenses/THIRD_PARTY_NOTICES.md`, `licenses/`, `web/LICENSE`). Verify pinned hashes in `upstream.lock.json`. Never package private state, tokens, logs, `.env` files, extracted official Desktop code, signing keys or the maintainer's `node_modules`.
3. Sign APKs locally only with a separate project keystore outside Git and CI (`CODEX_PHONE_SIGNING_DIR`, then `node scripts/sign-apk.mjs`; see `android/README.md`). Keep the same project signer across releases so phones can upgrade in place; never commit keys, password files, signed APKs or locally signed artifacts to Git. The Windows Setup EXE currently has no Authenticode signature; do not claim otherwise.
   - The Windows Setup is a lightweight installer that uses the user's system Node.js (`>=24.16.0`) and bundles `cloudflared.exe` plus prebuilt code/runtime dependencies; it does **not** bundle `node.exe` or Wrangler. Wrangler is installed on demand into `<state>/tools` (pinned to `package.json`'s version) the first time a Cloudflare login/deploy feature is used. Keep this layout small when changing packaging.
4. Only claim tests actually run on that build. Record exact tested Desktop/Android versions and leave physical-phone, mobile-data or live-relay checks explicitly untested unless exercised. Compilation and mock tests do not prove real phone or native compatibility.
5. Publish GitHub releases as **prerelease** tags `v<VERSION>` matching `package.json`. Attach the signed APK, `RemoteVibe-v<VERSION>-Setup.exe` and `SHA256SUMS` (and the source archive only after inspecting its contents). After uploading, download the assets, verify SHA-256 against local files, run the downloaded Setup `--self-test`, and verify the APK certificate signature.
6. Get explicit user approval before incurring paid costs, adding new cloud account authorizations, rotating real production credentials, or deleting cloud resources. Never bypass a rejected approval prompt.

## Security and operational constraints

- Public business HTTP/WSS must always require a phone session; reverse-proxy Host rewriting never grants authorization. Control and Agent endpoints use separate secrets on loopback only.
- Pairing codes are one-use, 10-minute and 20-attempt limited. Revoking a phone must invalidate its credential, sessions and active WebSockets. Never disable TLS verification or weaken these checks to make `doctor` pass.
- A paired phone can operate the desktop user's files and tools; relays terminate TLS and can inspect traffic (no application-level E2EE). Keep pairing codes, tokens and unsanitized private logs out of issues and chat.
- `licenses/` is still required by the Android build (`Apache-2.0.txt` is bundled into the APK) and third-party notices; do not delete it.

## Local deployment upgrades on this machine (会枝本机升级)

会枝已明确授权本机自动升级。每次完成影响本机运行的项目改动后，按下方流程通过检查、本地提交、原位升级并验证，除非本次另有要求。授权仅限本机私有实例，推送、发布和远程部署仍需单独明确授权。

Upgrading the maintainer's own running companion on this PC is purely local: **do not invoke the `infra-ops` skill** and do not touch remote VPS/Cloudflare configuration. The public endpoint `https://codex.huizhi.ink` already forwards (`provider: "provided"`) to the local gateway.

- The live private state directory is `%LOCALAPPDATA%\codex-phone-private` (not the default `%LOCALAPPDATA%\codex-phone`). Omitting `--state` makes `status`/`doctor` falsely report `service_not_running` while the real service is running.
- Before changing anything, check and run setup/doctor against the correct state root with JSON output:
  ```powershell
  node scripts/manage.mjs --state "$env:LOCALAPPDATA\codex-phone-private" status --json
  node scripts/manage.mjs --state "$env:LOCALAPPDATA\codex-phone-private" doctor --json
  ```
- Run `npm run build`, `npm test` (and `npm run build:panel` when touching the panel) before upgrading.
- Commit locally with Conventional Commits (English summary, no `Co-Authored-By` trailer). Do not push unless the user asks.
- Upgrade in place with the transactional installer (not bare `Install.ps1` without `--state`, which would target the wrong state root):
  ```powershell
  node scripts/install.mjs --upgrade --state "$env:LOCALAPPDATA\codex-phone-private"
  ```
  This stages a new generation directory, builds and verifies it before switching, preserves identity/secrets/paired phones/relay settings, restarts with `--supervise`, and rolls back the previous generation on failure. It never force-closes Codex Desktop.
- After upgrading, verify:
  - `install\active.json` under the state root has the new `generationId` and `bootstrapRoot` pointing at this checkout.
  - `status --json` returns `ok: true` with a new PID and `codeRoot` equal to the new generation root, and `doctor --json` shows `relay.ok: true` with unauthenticated HTTP/WS rejected.
  - Public static assets carry new version hashes in `dist/upstream/dist/index.html` (`phone-mobile.css?v=...`, `phone-recovery.js?v=...`, `assets/index-<hash>.css`). Fetches with those `?v=` URLs on `https://codex.huizhi.ink` must return 200 with `cache-control: public, max-age=31536000, immutable` and the new content (unsigned requests to `/assets/*` returning 401/403 is expected). Do not conclude the deployment failed by grepping `phone-mobile.css` for Vue component CSS — component styles live in the hashed `assets/index-*.css` bundle.
- Report remaining human actions honestly instead of forcing them:
  - On the phone, fully reopen the app (or refresh) so it loads the fresh `index.html`; pairing stays intact and no APK reinstall is needed for web-only changes.
  - `RemoteVibe.exe` in the tray may still be an older generation process (its path is per-generation). Leave it running or ask the user to choose "退出面板（服务保持原状）" and reopen it; never kill it forcefully.
  - If `doctor` reports `desktop_normal_exit_required` (e.g. desktop debug port owner mismatch or multiple Codex processes), only the user can normally exit Codex Desktop including its tray icon so the companion can reopen and attach it.
