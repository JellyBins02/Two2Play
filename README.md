# Two2Play

A modular, cozy two-player browser mini-game & music lounge built with HTML, CSS, ES Modules, **PeerJS (WebRTC)**, and **SweetAlert2** so two separate devices can connect and hang out side by side **without a database**.

## Project Structure

- `index.html` — App shell, shared lobby/join/home screens, and mount points for the Music Room and mini-games.
- `styles.css` — Shared warm theme, Music Room audio-only bar, and mini-game layout styles.
- `app.js` — Core room management, PeerJS networking, screen routing, SweetAlert2 outcome modal, and leave-room logout guard.
- `music.js` — Self-contained **Music Room** module (YouTube & Spotify audio-only embeds, lowest-common-denominator paid account check, and room-exit logout verification).
- `games/rowing.js` — Self-contained **Rowing Race** module (competitive tap sprint).
- `games/flappy.js` — Self-contained **Flappy Duo** module (side-by-side dual-canvas arcade survival).
- `games/kitchen.js` — Self-contained **Kitchen Rush** module (cooperative 2-player order prep & plating).
