# Harness 0.3.0-rc.3 compatibility build

Version: `1.1.71-compat.0.3.0rc3.1`.
Branch: `fix/dsh-0.3.0-rc3-20261217-165542`.
Base: the complete previous delivery, `7f5e24677d393cff209def82f7391673c81f9357`.
Original authorship, assets and licenses are retained. Previous
[0.2.2, CLI-backup, cwd and Windows restart fixes](compat-0.2.2-rc.3.md)
remain included.

## Changes

The inspected official Windows desktop is `0.3.0-rc.3`, build
`4dc8703c334f03becd46d65654a70ca4303424be`.

- Patch 40 adapts the new presentation block. Complete presets retain the
  injected and other waterfall sections, a single original complete section,
  canonical ordering, required contexts and provider-owned tools. The native
  per-session admission capture and `systemUpdates()` callback stay intact.
- Patch 55 handles the new admission protocol. Changed instructions replace
  the existing system head and clear additional old system nodes. Unchanged
  instructions emit no updates; retry and compaction recovery keep their
  native behavior. Native section attribution and retirement remain supported.
- Patch 74 prepares the prompt between `ToolStep.capture()` and assembly,
  preserving tool-step identity, model selection, cancellation and rejection.
- Sandbox variants retain the new host display fields, native weaker-mode
  no-op and actual aborts. The updated reminder-listener shape is recognized.
- The runtime resolver follows only direct same-directory `shared-*.js`
  imports from known tool entry points. In this build the running pipeline
  resides in `shared-DQyaYz78.js`, not the exported wrapper or types copy.
  Explicit tool rejection/cancellation and agent-less denials are preserved.
- The host-content guard rejects unmarked modules, stale markers over live
  destructive branches and unrecognized 0.3 presentation code. The WSH helper
  serializes the same self-contained predicate. Status with no pending rows
  alone is not accepted as proof that injection works.
- The assembly wrapper propagates native 0.3 errors instead of substituting
  an empty object without the required `systemUpdates()` method.
- The client manifest removes `dsh-client-runtime`, which is absent in 0.3.
  Its remaining client dependencies are shipped by the inspected desktop.

## Verification

- All **193 regression tests passed**, zero failures/skips, on Windows x64
  with standalone Node **24.21.0** and PowerShell 5.1. Existing real harmless
  PowerShell launcher and disposable ASAR-helper tests remain included.
- New tests execute literal host fragments and native admission/projection
  functions with synthetic services: LF/CRLF, repeat application, complete
  presets, required contexts, tool identity, first/subsequent steps, unchanged
  steps, retry, compaction recovery, retirement, unknown shapes, actual aborts
  and stale-marker rejection. The client factory/dock registration is checked
  with synthetic responses; no browser is opened or rendered by that test.
- **Eight** offline integration cases load the installed full SystemPrompt
  and Cordis **4.2.1**, both with and without the outer assembly wrapper.
  They verify actual emitted system messages, changes/no-ops, compaction retry,
  strict errors, tools and literal directory refresh. **Five** additional
  cases invoke the real exported runtime pipeline after in-memory patching.
  These use Electron **44.11.5** and its Node **24.22.3**.
- The isolated source audit covers **57** target files: **59** patch entries
  change **46** files; all **36** changed JavaScript files parse. A second
  pass changes nothing. No target remains pending or strictly unmatched, and
  the stronger host-content guard passes.

Inputs came from the local official application; no npm archive was downloaded
or claimed verified. Paths, line ranges, full-module hashes and client inventory
are in `tests/fixtures/host-0.3.0-rc.3.json`. SystemPrompt SHA-256:
`8b77eb8261320dcdc956b2e0be7164892bd37a2ea9707df1bb3e731fdb01c16f`.

No real profile installation, Apply, installed ASAR rewrite/swap, desktop
restart, authenticated model call or rendered UI test was performed for this
delivery. Older optional provider/rewind/PTC needles whose targets changed or
are absent remain skipped; this is not a claim that every historical optional
feature is active. Other builds and operating systems need separate validation.

## Package and installation

The full-source TGZ includes every tracked file at the delivery commit, with
tests, provenance and licenses. It excludes Git history and local user data.
With a working `dsh` command:

```powershell
dsh plugin --profile desktop add "C:\full\path\dsh-purge-1.1.71-compat.0.3.0rc3.1-full-source.tgz"
```

The companion delivery instructions provide a fixed-commit online URL.
Install over an existing copy rather than uninstalling first to preserve user
prompts and rules. Installing the plugin does not Apply host patches or restart
the desktop: startup auto-apply and built-in updating remain disabled.
After finishing current work, reopen Harness, choose dsh-purge / Clean / Apply,
then open a new chat after its successful restart. Save any failure report.
Do not manually remove the official archive to force the host-content check.

Run fixture regressions from the source root:

```sh
node --test --test-reporter=spec tests/*.test.mjs
```

`scripts/check-installed-030rc3.mjs` reproduces the offline native integration
against an original sealed 0.3.0-rc.3 installation when run in that desktop's
Electron Node mode with `--expose-internals`. It uses only loader replacements
and synthetic session/projection/approval state; it does not boot a Host.
