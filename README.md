# Two2Play

A two-player browser mini-game app built with HTML, CSS, JavaScript, and **PeerJS (WebRTC)** so two separate devices can connect and race in real time **with no database or backend server**.

## How Two Devices Connect (No Database)

1. **Creator becomes the host:** When Player A creates a room, Two2Play registers a PeerJS host ID (your room code) using Google STUN and public TURN ICE servers.
2. **Joiner connects over WebRTC:** Player B opens the invite link (`?code=...`) or enters the room code on the **Join** screen, types their name, and taps **Join room**.
3. **Live sync:** Player A holds the room state and broadcasts player joins, Rowing Race taps, and race resets directly to Player B over a PeerJS data channel.

## Running on GitHub Pages or Locally

Host `index.html`, `styles.css`, and `app.js` over HTTPS or `http://localhost` (WebRTC peer connections require a normal HTTP/HTTPS origin rather than `file://`).
