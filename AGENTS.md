# codex-phone agent instructions

This is an unofficial, self-hosted Windows/Android companion for **existing native Codex Desktop conversations**. Read README.md and docs/agent-setup.md before installation; Chinese instructions are in README.zh-CN.md and docs/agent-setup.zh-CN.md.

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
- Run `npm run build`, `npm test`, `npm run audit:publish` and the relevant Windows/Android checks. Use Conventional Commits, no Co-Authored-By trailer.
- For maintainer-requested changes to `SunS1eep1ng/codex-phone`, commit and push completed changes after the relevant checks pass. Release publication and live deployment are separate tasks.
- Preserve the working private deployment when developing or testing another instance. Use a separate state root, process identity and adapter namespace.

## Local deployment upgrades on this machine (会枝本机升级)

Upgrading the maintainer's own running companion on this PC is purely local: **do not invoke the `infra-ops` skill** and do not touch remote VPS/Cloudflare configuration. The public endpoint `https://codex.huizhi.ink` already forwards (`provider: "provided"`) to the local gateway.

- The live private state directory is `%LOCALAPPDATA%\codex-phone-private` (not the default `%LOCALAPPDATA%\codex-phone`). Omitting `--state` makes `status`/`doctor` falsely report `service_not_running` while the real service is running.
- Before changing anything, check and run setup/doctor against the correct state root with JSON output:
  ```powershell
  node scripts/manage.mjs --state "$env:LOCALAPPDATA\codex-phone-private" status --json
  node scripts/manage.mjs --state "$env:LOCALAPPDATA\codex-phone-private" doctor --json
  ```
- Run `npm run build`, `npm test`, `npm run audit:publish` (and `npm run build:panel` when touching the panel) before upgrading. `audit:publish` checks `git ls-files` against `public-files.json`, so stage deleted source files (`git add <deleted paths>`) and keep the manifest in sync before running the audit.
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
