// Two2Play - static frontend without external database dependencies.
// Uses in-memory state + localStorage/BroadcastChannel so two tabs/windows on the same browser can play together,
// or can be used as a pure local UI prototype without any backend configuration.

const $ = (id) => document.getElementById(id);
const screens = ["home", "name", "join", "games", "rowing"];
let room = null, player = null, flow = "create";
let toastTimer = null, tapLock = false;

const STORAGE_PREFIX = "two2play-room-";
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("two2play-sync") : null;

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
function getStoredRoom(code) {
  try {
    return JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}${code}`) || "null");
  } catch {
    return null;
  }
}
function setStoredRoom(roomData) {
  if (!roomData) return;
  localStorage.setItem(`${STORAGE_PREFIX}${roomData.code}`, JSON.stringify(roomData));
  if (channel) channel.postMessage({ type: "room-update", code: roomData.code, room: roomData });
}
function removeStoredRoom(code) {
  localStorage.removeItem(`${STORAGE_PREFIX}${code}`);
  if (channel) channel.postMessage({ type: "room-closed", code });
}

function handleRoomSync(updatedRoom) {
  if (!room || !updatedRoom || updatedRoom.code !== room.code) return;
  if (updatedRoom.status === "closed") {
    toast("This room is no longer available.");
    clearSession();
    showScreen("home");
    return;
  }
  room = updatedRoom;
  renderRoom();
}

if (channel) {
  channel.onmessage = (event) => {
    const msg = event.data;
    if (!msg || !room || msg.code !== room.code) return;
    if (msg.type === "room-closed") {
      toast("This room is no longer available.");
      clearSession();
      showScreen("home");
    } else if (msg.type === "room-update") {
      handleRoomSync(msg.room);
    }
  };
}

window.addEventListener("storage", (event) => {
  if (!room || event.key !== `${STORAGE_PREFIX}${room.code}`) return;
  if (!event.newValue) {
    toast("This room is no longer available.");
    clearSession();
    showScreen("home");
    return;
  }
  try {
    handleRoomSync(JSON.parse(event.newValue));
  } catch {}
});

function saveSession() {
  sessionStorage.setItem("two2play-session", JSON.stringify({ code: room.code, player }));
}
function clearSession() {
  sessionStorage.removeItem("two2play-session");
  room = null;
  player = null;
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

function createRoom(name) {
  const slot = "A", code = makeCode();
  player = { slot, name, id: crypto.randomUUID() };
  room = {
    code,
    createdAt: Date.now(),
    status: "waiting",
    players: { A: { id: player.id, name } },
    game: { selected: "rowing", red: 0, blue: 0, winner: null }
  };
  setStoredRoom(room);
  saveSession();
  setConnection("Local room ready");
  showScreen("games");
}

function joinRoom(code, name) {
  const data = getStoredRoom(code);
  if (!data) {
    $("join-error").textContent = "Room not found in this browser. Open another tab on this device or check the code.";
    return;
  }
  if (data.players?.B) {
    $("join-error").textContent = "This room already has two players.";
    return;
  }
  if (data.status === "closed") {
    $("join-error").textContent = "This room is no longer active.";
    return;
  }
  player = { slot: "B", name, id: crypto.randomUUID() };
  data.players.B = { id: player.id, name };
  data.status = "playing";
  room = data;
  setStoredRoom(room);
  saveSession();
  setConnection("Local room ready");
  showScreen("games");
}

function tapRow() {
  if (!room || !player || tapLock) return;
  const latest = getStoredRoom(room.code) || room;
  if (latest.game?.winner || !latest.players?.A || !latest.players?.B) return;
  tapLock = true;
  const key = player.slot === "A" ? "red" : "blue";
  const nextVal = Math.min(100, Number(latest.game[key] || 0) + 1.25);
  latest.game[key] = nextVal;
  if (nextVal >= 100) {
    latest.game.winner = player.slot;
  }
  room = latest;
  setStoredRoom(room);
  renderRoom();
  tapLock = false;
}

function resetRace() {
  if (!room || !player || player.slot !== "A") {
    toast("Only the room creator can reset the race.");
    return;
  }
  const latest = getStoredRoom(room.code) || room;
  latest.game = { selected: "rowing", red: 0, blue: 0, winner: null };
  room = latest;
  setStoredRoom(room);
  renderRoom();
  toast("A new race is ready!");
}

async function shareRoom() {
  if (!room) return;
  const url = new URL(location.href);
  url.search = `?code=${room.code}`;
  url.hash = "";
  const shareData = { title: "Join my Two2Play room", text: `Join my room on Two2Play. Room code: ${room.code}`, url: url.toString() };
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

function leaveRoom() {
  if (room && player?.slot === "A") {
    removeStoredRoom(room.code);
  } else if (room && player?.slot === "B") {
    const latest = getStoredRoom(room.code);
    if (latest) {
      delete latest.players.B;
      latest.status = "waiting";
      setStoredRoom(latest);
    }
  }
  clearSession();
  setConnection("Local mode");
  history.replaceState({}, "", location.pathname);
  showScreen("home");
}

$("go-create").addEventListener("click", () => { flow = "create"; $("name-eyebrow").textContent = "CREATE A ROOM"; $("name-heading").textContent = "What should we call you?"; $("player-name").value = ""; showScreen("name"); });
$("go-join").addEventListener("click", () => { $("join-code").value = getInviteCode(); $("join-name").value = ""; $("join-error").textContent = ""; showScreen("join"); });
document.querySelectorAll("[data-back]").forEach(b => b.addEventListener("click", () => showScreen(b.dataset.back)));
$("name-form").addEventListener("submit", e => {
  e.preventDefault();
  const name = $("player-name").value.trim();
  if (!name) return;
  $("name-submit").disabled = true;
  createRoom(name);
  $("name-submit").disabled = false;
});
$("join-form").addEventListener("submit", e => {
  e.preventDefault();
  const code = $("join-code").value.trim().toUpperCase();
  const name = $("join-name").value.trim();
  $("join-error").textContent = "";
  if (code.length !== 6 || !name) { $("join-error").textContent = "Enter a valid 6-character room code and your name."; return; }
  joinRoom(code, name);
});
$("share-room").addEventListener("click", shareRoom);
$("leave-room").addEventListener("click", leaveRoom);
$("open-rowing").addEventListener("click", () => { showScreen("rowing"); renderRoom(); });
$("back-to-games").addEventListener("click", () => showScreen("games"));
$("row-button").addEventListener("click", tapRow);
$("reset-race").addEventListener("click", resetRace);

setConnection("Local mode");

// Invitation links open the Join Room screen with the room code already filled in.
const inviteCode = getInviteCode();
if (inviteCode) {
  $("join-code").value = inviteCode;
  showScreen("join");
} else {
  showScreen("home");
}

// Restore this browser tab's room session after refreshing.
try {
  const saved = JSON.parse(sessionStorage.getItem("two2play-session") || "null");
  if (saved?.code && saved?.player && !inviteCode) {
    const existing = getStoredRoom(saved.code);
    if (existing && existing.status !== "closed") {
      room = existing;
      player = saved.player;
      setConnection("Local room ready");
      showScreen("games");
      renderRoom();
    } else {
      clearSession();
    }
  }
} catch {}
