# Harness 0.2.2-rc.3 compatibility build

Version: `1.1.71-compat.0.2.2rc3.1`.
Branch: `fix/dsh-0.2.2-rc3-20261115-151929`.
Base: `c0fe52afdc6fd502464dd49992a260923ff81e77`.
Original authorship, assets and licenses are retained. The previous
[CLI backup, cwd and Windows restart fixes](compat-0.2.2-rc.1.md) remain included.

## Changes

The local official Windows build is `0.2.2-rc.3`, commit
`6b729fedde0c8fd03af7afdf5a711aa64fe87c3b`. This build adds literal variants
for its approval sentence, typed sandbox errors, display-reason helper,
reminder listeners, five-tab message guard, model/tool-aware pre-step assembly
and desktop profile fallback. Older variants remain available.

Pre-step preparation runs before assembly inside the host's existing try/catch
boundary. Model selection, resolved tools, rejection handling and tool-set
disposal on failure are preserved. The missing-message guard keeps the original
turn-termination behavior. Actual aborted escalation calls still throw.

The tool pipeline resolver includes `dsh-tools/lib/pipeline.js`, actually
exported as `./pipeline`, and its unbundled types copy. Patching only the types
copy misses the running implementation. Its no-channel adaptation retains
explicit tool rejection/cancellation and agent-less execution denial.
Split PTC and deliverable guidance are found in `dsh-tool-executor-ptc` and
`dsh-deliverable-file-references`; old candidate paths remain available.

## Validation and limits

Windows x64, Node `24.21.0`, Windows PowerShell 5.1:

- **167 tests passed**, zero failures/skips, including harmless native
  launcher/helper and CLI-backup regressions.
- Literal rc.3 host fragments cover both line endings, repeat application,
  unfamiliar shapes, model/tool preservation, cleanup on failure, explicit
  tool rejection/cancellation and actual aborts.
- Complete-prompt tests include the rc.3 assembly block and preserve
  provider-owned tools and required contexts.
- An isolated public-source snapshot supplies 60 target files. The real
  patcher changes 63 patch entries and 50 files. All 40 changed JavaScript
  files parse; a second pass makes no changes. The production classifier
  finds no remaining pending or strict unmatched target. The host guard passes.
- Four offline integration cases load the installed full rc.3 SystemPrompt
  and Cordis under Electron `44.7.0` / Node `24.21.0`. Ordinary/complete prompts
  and context suppression render, preserve provider tools and refresh literal
  directory context. Source replacement exists only in that test process.

The rc.3 inputs came from the local official installation, not npm downloads.
Fixture paths, line numbers and full-module hashes are in
`tests/fixtures/host-0.2.2-rc.3.json`. SystemPrompt SHA-256:
`619c2f5d6291377e85eb2a682476ab5fa96a2c5e03230fbf0ed6c4d06fa704ac`.

Historical optional hooks need not all be active. Existing/no-op markers and
old Web/rewind hooks can remain skipped; old UI needles do not rewrite rc.3's
minified conversation bundle. No host-content check is bypassed.
No authenticated model request, real Apply/ASAR swap/restart, other installation
or other operating system was tested.

## Installation

Install over the existing plugin to retain prompts and rules. Do not uninstall
first. Startup auto-apply and built-in updating remain disabled. Installation
does not apply host patches or request a restart.

```powershell
dsh plugin --profile desktop add "C:\full\path\dsh-purge-1.1.71-compat.0.2.2rc3.1-full-source.tgz"
```

If `dsh` is not on PATH:

```powershell
& "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "C:\full\path\dsh-purge-1.1.71-compat.0.2.2rc3.1-full-source.tgz"
```

Finish current work, then reopen Harness yourself to load the new plugin.
Open dsh-purge, choose Clean / Apply and allow its normal restart. Open a new
chat, send an ordinary message and inspect `/purge status`. Keep error output;
do not manually remove `app.asar` to force activation.

The full-source archive contains every file tracked at the delivery commit,
including tests and provenance, excluding Git history and local user profiles,
credentials, diagnostics and untracked inputs.

```sh
node --test --test-reporter=spec tests/*.test.mjs
```
