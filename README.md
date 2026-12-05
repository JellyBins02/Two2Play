# Two2Play

A mobile-friendly, two-player browser game app built with pure HTML, CSS, and JavaScript—no external database or backend setup required. It can be run locally or hosted directly on GitHub Pages.

## Included in this version

- Home screen with **Create room** and **Join room**
- Create-room name prompt
- Game selection page with the room code and **Share** button together at the top
- Native device sharing (`navigator.share`) with clipboard fallback
- Invitation link opens the **Join Room** screen with the room code prefilled
- Join-room name prompt
- One available game: **Rowing Race**
- Two shared boat progress bars; each player sees only their own rowing button
- Local browser synchronization (`localStorage` + `BroadcastChannel`) so two tabs or windows in the same browser can join and race in real time without a backend

## Running & Testing Locally

Because there is no database configuration required, you can run the app immediately:

1. Open `index.html` via any local static server (such as VS Code Live Server, `npx serve`, or `python -m http.server`).
2. Create a room in one tab and copy the room code or share link.
3. Open a second browser tab/window to the same local URL, enter the room code, and join as Player B to play **Rowing Race** live.

## GitHub Pages

Upload these files to the root of your repository:

- `index.html`
- `styles.css`
- `app.js`

The `README.md` can also be committed for project notes. If deploying from a project subpath, the relative asset paths in `index.html` work out of the box.

## How the invitation works

The share link has this shape:

`https://YOUR-USERNAME.github.io/YOUR-REPOSITORY/?code=ABC123`

Opening it displays the Join Room screen and pre-fills the code. The recipient enters their name and taps **Join room**.

## Current prototype notes

- Without a cloud database, room sync works across tabs/windows within the same browser profile rather than across separate physical devices.
- The room creator is Player A (red); the joining player is Player B (blue).
- Only one game is currently listed: Rowing Race.
- The race starts when both players have joined; each tap adds a small amount of progress until the first boat reaches 100%.
- Only Player A can reset the race.
