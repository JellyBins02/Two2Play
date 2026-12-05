# Two2Play

A mobile-friendly, two-player browser game app built with HTML, CSS, JavaScript, and Firebase Realtime Database. It can be hosted on GitHub Pages.

## Included in this first version

- Home screen with **Create room** and **Join room**
- Create-room name prompt
- Game selection page with the room code and **Share** button together at the top
- Native device sharing (`navigator.share`) with clipboard fallback
- Invitation link opens the **Join Room** screen with the room code prefilled
- Join-room name prompt
- One available game: **Rowing Race**
- Two shared boat progress bars; each player sees only their own rowing button
- Room/session restoration in the same browser tab after switching to another app or refreshing

## Important: Firebase setup is required for online rooms

GitHub Pages hosts static files. It does not provide a realtime database or server. This project uses Firebase Realtime Database for room creation, joining, and synchronizing the race between two devices.

1. Create a project at [Firebase Console](https://console.firebase.google.com/).
2. Add a **Web app** to the project and copy its Firebase configuration.
3. Create a **Realtime Database**. Choose a nearby region (for example, Singapore if available).
4. In `app.js`, replace the placeholder values in `firebaseConfig` with your project's values. Use the exact `databaseURL` shown in the Firebase console.
5. In Firebase Realtime Database → Rules, use the starter rules below for initial testing.
6. Commit and push the files to your GitHub repository, then enable GitHub Pages.

### Starter Realtime Database rules (testing only)

These rules allow anyone who knows a room code to read and write room data. They are intentionally simple for a private prototype, **not secure for a public production app**. Do not store personal or sensitive information. Before sharing the app publicly, add Firebase Authentication and validate player membership/permissions with stricter rules or a trusted backend.

```json
{
  "rules": {
    "rooms": {
      "$roomCode": {
        ".read": true,
        ".write": true
      }
    }
  }
}
```

## GitHub Pages

Upload these files to the root of your repository:

- `index.html`
- `styles.css`
- `app.js`

The `README.md` can also be committed for setup notes. If deploying from a project subpath, the relative asset paths in `index.html` should work without a Vite base setting.

## How the invitation works

The share link has this shape:

`https://YOUR-USERNAME.github.io/YOUR-REPOSITORY/?code=ABC123`

Opening it displays the Join Room screen and pre-fills the code. The recipient enters their name and taps **Join room**. It does not automatically join them.

The creator remains in the room when the native share sheet opens. When they return to the browser, the room session is restored from `sessionStorage` and Firebase.

## Current prototype limitations

- The room creator is Player A (red); the joining player is Player B (blue).
- Only one game is currently listed: Rowing Race.
- The race starts when both players have joined; each tap adds a small amount of progress.
- The first boat to reach 100% wins.
- Only Player A can reset the race.
- The prototype uses permissive Firebase rules and has no account/login system, matchmaking, anti-cheat protection, or automatic room expiration.
- Firebase configuration values used by a browser app are visible to visitors. Security must come from Firebase rules and authentication, not hiding the web config.
