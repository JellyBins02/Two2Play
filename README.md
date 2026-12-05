# Two2Play

A two-player browser mini-game app built with HTML, CSS, JavaScript, and **PeerJS (WebRTC)** so two separate devices can connect and race in real time **with no database or backend server**.

## How Two Devices Connect (No Database)

1. **Creator becomes the host:** When Player A creates a room, Two2Play registers a PeerJS host ID (your room code) using Google STUN and public TURN ICE servers.
2. **Joiner connects over WebRTC:** Player B opens the invite link (`?code=...`) or enters the room code on the **Join** screen, types their name, and taps **Join room**.
3. **Automatic game launch & live sync:** When the room creator selects a game (such as **Rowing Race**), the joiner is automatically brought into that game screen, and rowing taps and race resets sync in real time.
4. **Background recovery:** A periodic heartbeat and `visibilitychange` check help restore the peer connection if the host switches to a messaging app to share the invite link and returns to the browser.

## Running on GitHub Pages or Locally

Host `index.html`, `styles.css`, and `app.js` over HTTPS or `http://localhost` (WebRTC peer connections require a normal HTTP/HTTPS origin rather than `file://`).
