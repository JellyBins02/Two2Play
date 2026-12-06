# Two2Play

A modular, cozy two-player browser mini-game lounge built with HTML, CSS, ES Modules, **PeerJS (WebRTC)**, and **SweetAlert2** so two separate devices can connect and play side by side **without a database**.

## Project Structure

- `index.html` — App shell and shared lobby/join/home screens.
- `styles.css` — Shared warm theme and mini-game layout styles.
- `app.js` — Core room management, PeerJS networking, screen routing, and host-controlled SweetAlert2 outcome modal.
- `games/rowing.js` — Self-contained **Rowing Race** module (competitive tap sprint).
- `games/flappy.js` — Self-contained **Flappy Duo** module (side-by-side dual-canvas arcade survival).
- `games/kitchen.js` — Self-contained **Kitchen Rush** module (cooperative 2-player order prep & plating).

## Adding a New Mini-Game Later

1. Create a new module in `games/<game-id>.js` exporting `{ id, createInitialState, renderCard, mount, onAction, render, getOutcome, stop }`.
2. Add `<section id="screen-<game-id>" class="screen"></section>` to `index.html`.
3. Import and register it inside `GAME_MODULES` in `app.js`.
