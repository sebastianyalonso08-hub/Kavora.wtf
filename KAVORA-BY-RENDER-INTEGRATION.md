# KAVORA BY -> Render integration

This build is based on Kavora.wtf and integrates the current kavora_by implementation where the two projects overlap.

Changes:
- Integrated kavora_by `server.js` into the Render-ready project, including its account compatibility and multiplayer room implementation.
- Integrated kavora_by `home.js` for the Character/avatar route and saved-color behavior.
- Kept the Render HTTP/WebSocket launcher and persistent JSON Data Saver from Kavora.wtf so the project remains deployable with `npm install` + `npm start`.
- Fixed the desktop notification/inbox dropdown: the original desktop `.topbar` used `overflow-x:auto`, which also clips the popup vertically. The topbar now allows the popup to render outside its bounds and uses a higher stacking level.
- Preserved the existing Kavora.wtf assets and page styling instead of replacing the UI with the stripped-down asset set from kavora_by.

Render:
- Build: `npm install --omit=dev`
- Start: `npm start`
- Node: 22.16.0
- Health: `/health`
