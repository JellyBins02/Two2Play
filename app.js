// Two2Play - static frontend with Firebase Realtime Database room sync.
// 1) Add your Firebase web app config below.
// 2) Enable Realtime Database and apply the rules in README.md.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import {
  getDatabase, ref, set, get, update, onValue, runTransaction, serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "YOUR_PROJECT_ID",
  appId: "YOUR_FIREBASE_APP_ID"
};

const $ = (id) => document.getElementById(id);
const screens = ["home", "name", "join", "games", "rowing"];
let db = null, roomUnsubscribe = null, room = null, player = null, flow = "create";
let toastTimer = null, tapLock = false;

function showScreen(name) {
  screens.forEach(s => $(`screen-${s}`).classList.toggle("active", s === name));
}
function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}
function configured() {
  return firebaseConfig.apiKey !== "YOUR_FIREBASE_API_KEY" &&
         firebaseConfig.projectId !== "YOUR_PROJECT_ID";
}
function setConnection(text) { $("connection-status").textContent = text; }
function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "";
  for (let i = 0; i < 6; i++) result += chars[Math.floor(Math.random() * chars.length)];
  return result;
}
function getInviteCode() {
  return new URLSearchParams(location.search).get("code")?.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "";
}
function roomRef(code) { return ref(db, `rooms/${code}`); }

function startRoomListener(code) {
  if (roomUnsubscribe) roomUnsubscribe();
  roomUnsubscribe = onValue(roomRef(code), snapshot => {
    if (!snapshot.exists()) {
      toast("This room is no longer available.");
      clearSession();
      showScreen("home");
      return;
    }
    room = snapshot.val();
    renderRoom();
  }, error => toast(`Connection issue: ${error.message}`));
}
function saveSession() {
  sessionStorage.setItem("two2play-session", JSON.stringify({code: room.code, player}));
}
function clearSession() {
  sessionStorage.removeItem("two2play-session");
  if (roomUnsubscribe) roomUnsubscribe();
  roomUnsubscribe = null; room = null; player = null;
}
function renderRoom() {
  if (!room) return;
  $("visible-room-code").textContent = room.code;
  const a = room.players?.A, b = room.players?.B;
  $("room-players").textContent = b ? `${a?.name || "Player A"} and ${b.name} are in the room.` : `Waiting for the other player… ${a?.name || "Player A"} is here.`;
  $("red-player-name").textContent = a?.name || "Player A";
  $("blue-player-name").textContent = b?.name || "Player B";
  const red = Number(room.game?.red || 0), blue = Number(room.game?.blue || 0);
  $("red-progress").style.width = `${red}%`;
  $("blue-progress").style.width = `${blue}%`;
  $("red-boat").style.left = `calc(${Math.min(red, 100)}% - 7px)`;
  $("blue-boat").style.left = `calc(${Math.min(blue, 100)}% - 7px)`;
  $("red-percent").textContent = `${Math.round(red)}%`;
  $("blue-percent").textContent = `${Math.round(blue)}%`;
  const bothReady = !!a && !!b;
  const finished = !!room.game?.winner;
  $("race-message").textContent = finished ? `${room.players[room.game.winner]?.name || "A player"} wins!` : bothReady ? "Both players are in. Start rowing!" : "Waiting for both players…";
  $("race-countdown").textContent = finished ? "RACE FINISHED" : bothReady ? "RACE IS ON" : "WAITING FOR PLAYER";
  const mine = player?.slot === "A" ? "red" : "blue";
  $("race-role").textContent = player ? `${player.name.toUpperCase()} · ${mine.toUpperCase()} BOAT` : "YOUR BOAT";
  const button = $("row-button");
  button.classList.toggle("blue", mine === "blue");
  button.disabled = !bothReady || finished || !player;
  button.textContent = finished ? "FINISH!" : bothReady ? "ROW!" : "WAITING…";
}
async function connectFirebase() {
  if (!configured()) {
    setConnection("Setup required");
    toast("Add your Firebase configuration in app.js first. See README.");
    return false;
  }
  if (!db) {
    const app = initializeApp(firebaseConfig);
    db = getDatabase(app);
  }
  setConnection("Connecting…");
  return true;
}
async function createRoom(name) {
  if (!await connectFirebase()) return;
  const slot = "A", code = makeCode();
  player = {slot, name, id: crypto.randomUUID()};
  room = {code, createdAt: Date.now(), status: "waiting",
    players: {A: {id: player.id, name}},
    game: {selected: "rowing", red: 0, blue: 0, winner: null}};
  try {
    await set(roomRef(code), room);
    saveSession();
    startRoomListener(code);
    setConnection("Room connected");
    showScreen("games");
  } catch (e) { toast(`Couldn't create room: ${e.message}`); }
}
async function joinRoom(code, name) {
  if (!await connectFirebase()) return;
  try {
    const snapshot = await get(roomRef(code));
    if (!snapshot.exists()) throw new Error("Room not found. Check the code and try again.");
    const data = snapshot.val();
    if (data.players?.B) throw new Error("This room already has two players.");
    if (data.status === "closed") throw new Error("This room is no longer active.");
    player = {slot: "B", name, id: crypto.randomUUID()};
    await update(roomRef(code), { "players/B": {id: player.id, name}, status: "playing" });
    saveSession();
    startRoomListener(code);
    setConnection("Room connected");
    showScreen("games");
  } catch (e) { $("join-error").textContent = e.message; }
}
async function tapRow() {
  if (!room || !player || tapLock) return;
  tapLock = true;
  const key = player.slot === "A" ? "red" : "blue";
  const progressRef = ref(db, `rooms/${room.code}/game/${key}`);
  try {
    const result = await runTransaction(progressRef, current => {
      if (room.game?.winner || !room.players?.A || !room.players?.B) return;
      return Math.min(100, Number(current || 0) + 1.25);
    });
    if (result.committed && Number(result.snapshot.val()) >= 100) {
      await update(roomRef(room.code), {"game/winner": player.slot});
    }
  } catch (e) { toast("Tap didn't register. Check your connection."); }
  tapLock = false;
}
async function resetRace() {
  if (!room || !player || player.slot !== "A") {
    toast("Only the room creator can reset the race.");
    return;
  }
  await update(roomRef(room.code), {game: {selected: "rowing", red: 0, blue: 0, winner: null}});
  toast("A new race is ready!");
}
async function shareRoom() {
  if (!room) return;
  const url = new URL(location.href);
  url.search = `?code=${room.code}`;
  url.hash = "";
  const shareData = {title: "Join my Two2Play room", text: `Join my room on Two2Play. Room code: ${room.code}`, url: url.toString()};
  try {
    if (navigator.share) await navigator.share(shareData);
    else {
      await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`);
      toast("Room invitation copied!");
    }
  } catch (e) {
    if (e.name !== "AbortError") {
      try { await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`); toast("Invitation copied to clipboard."); }
      catch { toast(`Room code: ${room.code}`); }
    }
  }
}
async function leaveRoom() {
  if (room && player?.slot === "A" && db) {
    try { await update(roomRef(room.code), {status: "closed"}); } catch {}
  } else if (room && player?.slot === "B" && db) {
    try { await update(roomRef(room.code), {"players/B": null, status: "waiting"}); } catch {}
  }
  clearSession();
  setConnection("Not connected");
  history.replaceState({}, "", location.pathname);
  showScreen("home");
}

$("go-create").addEventListener("click", () => { flow = "create"; $("name-eyebrow").textContent = "CREATE A ROOM"; $("name-heading").textContent = "What should we call you?"; $("player-name").value = ""; showScreen("name"); });
$("go-join").addEventListener("click", () => { $("join-code").value = getInviteCode(); $("join-name").value = ""; $("join-error").textContent = ""; showScreen("join"); });
document.querySelectorAll("[data-back]").forEach(b => b.addEventListener("click", () => showScreen(b.dataset.back)));
$("name-form").addEventListener("submit", async e => {
  e.preventDefault();
  const name = $("player-name").value.trim();
  if (!name) return;
  $("name-submit").disabled = true;
  await createRoom(name);
  $("name-submit").disabled = false;
});
$("join-form").addEventListener("submit", async e => {
  e.preventDefault();
  const code = $("join-code").value.trim().toUpperCase();
  const name = $("join-name").value.trim();
  $("join-error").textContent = "";
  if (code.length !== 6 || !name) { $("join-error").textContent = "Enter a valid 6-character room code and your name."; return; }
  await joinRoom(code, name);
});
$("share-room").addEventListener("click", shareRoom);
$("leave-room").addEventListener("click", leaveRoom);
$("open-rowing").addEventListener("click", () => { showScreen("rowing"); renderRoom(); });
$("back-to-games").addEventListener("click", () => showScreen("games"));
$("row-button").addEventListener("click", tapRow);
$("reset-race").addEventListener("click", resetRace);

// Invitation links open the Join Room screen with the room code already filled in.
const inviteCode = getInviteCode();
if (inviteCode) {
  $("join-code").value = inviteCode;
  showScreen("join");
} else {
  showScreen("home");
}

// Restore this browser tab's room session after returning from another app or refreshing.
try {
  const saved = JSON.parse(sessionStorage.getItem("two2play-session") || "null");
  if (saved?.code && saved?.player && !inviteCode && configured()) {
    connectFirebase().then(async ok => {
      if (!ok) return;
      const snap = await get(roomRef(saved.code));
      if (snap.exists()) {
        room = snap.val(); player = saved.player; startRoomListener(saved.code);
        setConnection("Room connected"); showScreen("games");
      } else clearSession();
    }).catch(() => setConnection("Reconnection needed"));
  }
} catch {}
