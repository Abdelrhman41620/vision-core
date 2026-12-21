# vision-core

Private repository for **Vision**, a personal Windows desktop assistant.

Vision is built on [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm),
which is MIT licensed. This repository does **not** contain AnythingLLM's source:
the build clones it at a pinned tag (`v1.21.0`) so the upstream licence,
copyright notices and history stay with the upstream project.

## What is here

```
.github/workflows/vision-windows-build.yml   CI: builds a Windows installer on windows-latest
vision-desktop/                              the Vision desktop shell (Electron)
  main.js                                    starts the AnythingLLM server + collector, owns the window
  preload.js                                 allow-listed bridge, no Node in the renderer
  package.json                               electron-builder config (NSIS, per-user)
docs/WINDOWS_BUILD.md                        what each step does and what will break first
```

## Step 1 (this repository's current state)

Prove the packaging path: a green run that produces `Vision-Setup-0.1.0.exe`
showing the **stock AnythingLLM interface**. No Vision UI yet — that waits on an
approved design.

Run it: Actions → "Vision Windows build (stock AnythingLLM UI)" → Run workflow.

## Later steps

1. Vision-branded shell (window, icon, tray) once the design is approved.
2. Replace the frontend with the Vision interface.
3. Fold in the Vision tool layer (MCP server) so the agent can act on the PC.

## Licence

The Vision shell in this repository is MIT. AnythingLLM is MIT, © Mintplex Labs.
See `THIRD_PARTY_NOTICES.md`.
