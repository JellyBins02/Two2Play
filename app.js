// Two2Play - peer-to-peer room sync across two separate devices via PeerJS (WebRTC).
// No database or backend server is required; the room creator acts as the host peer.

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  {
    urls: [
      "turn:openrelay.metered.ca:80",
      "turn:openrelay.metered.ca:443",
      "turn:openrelay.metered.ca:443?transport=tcp"
    ],
    username: "openrelayproject",
    credential: "openrelayproject"
  }
];

const $ = (id) => document.getElementById(id);
const screens = ["home", "name", "join", "games", "rowing"];

let room = null;
let player = null;
let isHost = false;
let peer = null;
let myPeerId = null;
let hostConn = null;
let clientConns = {};
let joinTimeout = null;
let toastTimer = null;
let tapLock = false;
let lastSeenLaunchId = 0;
let intentionalLeave = false;

function showScreen(name) {
  screens.forEach(s => $(`screen-${s}`).classList.toggle("active", s === name));
  if (name === "games" || name === "rowing") {
    renderRoom();
  }
}

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

function setConnection(text) {
  $("connection-status").textContent = text;
}

function makeRoomCode() {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  let result = "t2";
  for (let i = 0; i < 6; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

function normalizeCode(raw) {
  return String(raw || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12);
}

function getInviteCode() {
  const params = new URLSearchParams(location.search);
  const fromQuery = normalizeCode(params.get("code"));
  if (fromQuery) return fromQuery;
  const fromHash = normalizeCode(location.hash.replace(/^#/, ""));
  return fromHash;
}

function saveSession() {
  if (!room || !player) return;
  try {
    sessionStorage.setItem("two2play-session", JSON.stringify({
      code: room.code,
      isHost,
      player
    }));
  } catch {}
}

function clearSession() {
  try {
    sessionStorage.removeItem("two2play-session");
  } catch {}
}

function cleanupPeer(destroyPeer = true) {
  clearTimeout(joinTimeout);
  joinTimeout = null;
  if (hostConn) {
    try { hostConn.close(); } catch {}
    hostConn = null;
  }
  if (destroyPeer) {
    Object.values(clientConns).forEach(conn => {
      try { conn.close(); } catch {}
    });
    clientConns = {};
    if (peer) {
      try { peer.destroy(); } catch {}
      peer = null;
    }
    myPeerId = null;
  }
}

function broadcastRoom() {
  if (!isHost || !room) return;
  const payload = { type: "room-state", room };
  Object.values(clientConns).forEach(conn => {
    if (conn && conn.open) {
      conn.send(payload);
    }
  });
  renderRoom();
}

function sendToHost(payload) {
  if (isHost || !hostConn || !hostConn.open) return false;
  hostConn.send(payload);
  return true;
}

function renderRoom() {
  if (!room) return;
  $("visible-room-code").textContent = room.code.toUpperCase();
  const a = room.players?.A;
  const b = room.players?.B;

  $("room-players").textContent = b
    ? `${a?.name || "Player A"} and ${b.name} are in the room.`
    : `Waiting for the other player… ${a?.name || "Player A"} is here.`;

  $("red-player-name").textContent = a?.name || "Player A";
  $("blue-player-name").textContent = b?.name || "Player B";

  const red = Number(room.game?.red || 0);
  const blue = Number(room.game?.blue || 0);

  $("red-progress").style.width = `${red}%`;
  $("blue-progress").style.width = `${blue}%`;
  $("red-boat").style.left = `calc(${Math.min(red, 100)}% - 7px)`;
  $("blue-boat").style.left = `calc(${Math.min(blue, 100)}% - 7px)`;
  $("red-percent").textContent = `${Math.round(red)}%`;
  $("blue-percent").textContent = `${Math.round(blue)}%`;

  const bothReady = !!a && !!b;
  const finished = !!room.game?.winner;

  $("race-message").textContent = finished
    ? `${room.players[room.game.winner]?.name || "A player"} wins!`
    : bothReady
      ? "Both players are in. Start rowing!"
      : "Waiting for both players…";

  $("race-countdown").textContent = finished
    ? "RACE FINISHED"
    : bothReady
      ? "RACE IS ON"
      : "WAITING FOR PLAYER";

  const mine = player?.slot === "A" ? "red" : "blue";
  $("race-role").textContent = player
    ? `${player.name.toUpperCase()} · ${mine.toUpperCase()} BOAT`
    : "YOUR BOAT";

  const button = $("row-button");
  button.classList.toggle("blue", mine === "blue");
  button.disabled = !bothReady || finished || !player;
  button.textContent = finished ? "FINISH!" : bothReady ? "ROW!" : "WAITING…";

  const resetBtn = $("reset-race");
  resetBtn.disabled = !isHost;
  resetBtn.title = isHost ? "" : "Only the room creator can start a new race";
}

function applyRowTap(slot) {
  if (!isHost || !room) return;
  if (room.game?.winner || !room.players?.A || !room.players?.B) return;
  const key = slot === "A" ? "red" : "blue";
  const nextVal = Math.min(100, Number(room.game[key] || 0) + 1.25);
  room.game[key] = nextVal;
  if (nextVal >= 100) {
    room.game.winner = slot;
  }
  broadcastRoom();
}

function applyResetRace() {
  if (!isHost || !room) return;
  room.game = {
    selected: "rowing",
    launchId: room.game?.launchId || 1,
    red: 0,
    blue: 0,
    winner: null
  };
  broadcastRoom();
}

function openSelectedGameAsHost(gameName) {
  if (!isHost || !room) return;
  const nextLaunchId = Number(room.game?.launchId || 0) + 1;
  room.game = {
    selected: gameName,
    launchId: nextLaunchId,
    red: Number(room.game?.red || 0),
    blue: Number(room.game?.blue || 0),
    winner: room.game?.winner || null
  };
  broadcastRoom();
  if (gameName === "rowing") {
    showScreen("rowing");
  }
}

function syncClientToHostGame() {
  if (isHost || !room?.game) return;
  const launchId = Number(room.game.launchId || 0);
  if (launchId > 0 && launchId !== lastSeenLaunchId) {
    lastSeenLaunchId = launchId;
    if (room.game.selected === "rowing") {
      showScreen("rowing");
    }
  }
}

function handleHostMessage(conn, msg) {
  if (!isHost || !room || !msg) return;

  if (msg.type === "join-request") {
    const joinerName = String(msg.name || "").trim().slice(0, 18);
    if (!joinerName) {
      conn.send({ type: "join-error", message: "Please enter a valid name." });
      return;
    }
    if (room.players?.B && room.players.B.peerId !== conn.peer) {
      conn.send({ type: "join-error", message: "This room already has two players." });
      return;
    }
    const joinerId = msg.playerId || crypto.randomUUID();
    room.players.B = { id: joinerId, name: joinerName, peerId: conn.peer };
    room.status = "playing";
    clientConns[conn.peer] = conn;
    conn.send({
      type: "join-accepted",
      player: { slot: "B", name: joinerName, id: joinerId },
      room
    });
    toast(`${joinerName} joined the room!`);
    broadcastRoom();
    return;
  }

  if (msg.type === "row-tap") {
    const slot = room.players?.B?.peerId === conn.peer ? "B" : null;
    if (slot) applyRowTap(slot);
    return;
  }

  if (msg.type === "leave-room") {
    if (room.players?.B?.peerId === conn.peer) {
      delete room.players.B;
      room.status = "waiting";
      delete clientConns[conn.peer];
      toast("The other player left the room.");
      broadcastRoom();
    }
  }
}

function handleClientMessage(msg) {
  if (!msg) return;

  if (msg.type === "join-accepted") {
    clearTimeout(joinTimeout);
    joinTimeout = null;
    $("join-submit").disabled = false;
    player = msg.player;
    room = msg.room;
    lastSeenLaunchId = Number(room?.game?.launchId || 0);
    saveSession();
    setConnection("Connected");
    if (room?.game?.selected === "rowing" && lastSeenLaunchId > 0) {
      showScreen("rowing");
    } else {
      showScreen("games");
    }
    return;
  }

  if (msg.type === "join-error") {
    clearTimeout(joinTimeout);
    joinTimeout = null;
    $("join-submit").disabled = false;
    $("join-error").textContent = msg.message || "Could not join room.";
    return;
  }

  if (msg.type === "room-state") {
    room = msg.room;
    renderRoom();
    syncClientToHostGame();
    return;
  }

  if (msg.type === "room-closed") {
    toast("The room creator closed this room.");
    leaveRoom(true);
  }
}

function bindHostPeerEvents(targetPeer, hostName) {
  targetPeer.on("open", (id) => {
    myPeerId = id;
    if (room) room.code = id;
    saveSession();
    setConnection("Room open");
    $("name-submit").disabled = false;
    if (!$("screen-games").classList.contains("active") && !$("screen-rowing").classList.contains("active")) {
      showScreen("games");
    } else {
      renderRoom();
    }
  });

  targetPeer.on("connection", (conn) => {
    conn.on("data", (msg) => handleHostMessage(conn, msg));
    conn.on("close", () => {
      delete clientConns[conn.peer];
      if (room?.players?.B?.peerId === conn.peer) {
        delete room.players.B;
        room.status = "waiting";
        toast("The other player disconnected.");
        broadcastRoom();
      }
    });
    conn.on("error", () => {
      delete clientConns[conn.peer];
    });
  });

  targetPeer.on("error", (err) => {
    if (intentionalLeave || !isHost || !room) return;
    $("name-submit").disabled = false;
    if (err.type === "unavailable-id") {
      if (myPeerId) {
        setConnection("Room open");
        return;
      }
      toast("Room code collision—retrying…");
      createHostRoom(hostName);
      return;
    }
    if (!["network", "socket-error", "socket-closed", "server-error", "disconnected"].includes(err.type)) {
      setConnection("Connection issue");
      toast(`Couldn't open room: ${err.type || err.message || "network error"}`);
    }
  });
}

function createHostRoom(hostName, existingCode = null) {
  if (typeof Peer === "undefined") {
    toast("Peer connection library failed to load. Check your internet connection.");
    $("name-submit").disabled = false;
    return;
  }

  intentionalLeave = false;
  cleanupPeer(true);
  isHost = true;
  const code = existingCode || makeRoomCode();
  if (!room || !player) {
    player = { slot: "A", name: hostName, id: crypto.randomUUID() };
    room = {
      code,
      createdAt: Date.now(),
      status: "waiting",
      players: { A: { id: player.id, name: hostName } },
      game: { selected: null, launchId: 0, red: 0, blue: 0, winner: null }
    };
  } else {
    room.code = code;
  }

  setConnection("Creating room…");
  peer = new Peer(code, { config: { iceServers: ICE_SERVERS } });
  bindHostPeerEvents(peer, hostName);
}

function connectClientToHost(targetCode, guestName, isReconnect = false) {
  if (typeof Peer === "undefined") {
    $("join-submit").disabled = false;
    $("join-error").textContent = "Peer connection library failed to load.";
    return;
  }

  cleanupPeer(true);
  isHost = false;
  if (!isReconnect) {
    $("join-error").textContent = "";
    setConnection("Connecting…");
  }

  peer = new Peer(undefined, { config: { iceServers: ICE_SERVERS } });

  if (!isReconnect) {
    joinTimeout = setTimeout(() => {
      if (!room) {
        $("join-submit").disabled = false;
        setConnection("Not connected");
        $("join-error").textContent = "Could not reach that room. Check the code and make sure the host's tab is open.";
      }
    }, 12000);
  }

  peer.on("open", (id) => {
    myPeerId = id;
    const conn = peer.connect(targetCode, { reliable: true });
    hostConn = conn;

    conn.on("open", () => {
      conn.send({
        type: "join-request",
        name: guestName,
        playerId: player?.id || crypto.randomUUID()
      });
    });

    conn.on("data", (msg) => handleClientMessage(msg));

    conn.on("close", () => {
      if (intentionalLeave) return;
      if (!room) {
        clearTimeout(joinTimeout);
        $("join-submit").disabled = false;
        setConnection("Not connected");
        $("join-error").textContent = "Connection closed before joining the room.";
      } else {
        setConnection("Reconnecting…");
      }
    });

    conn.on("error", () => {
      if (intentionalLeave) return;
      clearTimeout(joinTimeout);
      if (!room) {
        $("join-submit").disabled = false;
        setConnection("Not connected");
        $("join-error").textContent = "Unable to connect to the host. Check the room code.";
      }
    });
  });

  peer.on("error", (err) => {
    if (intentionalLeave) return;
    clearTimeout(joinTimeout);
    if (!room) {
      $("join-submit").disabled = false;
      setConnection("Not connected");
      if (err.type === "peer-unavailable") {
        $("join-error").textContent = "Room not found or the creator isn't online. Check the code and try again.";
      } else {
        $("join-error").textContent = `Connection error (${err.type || "network"}). Try again.`;
      }
    }
  });
}

function joinHostRoom(rawCode, guestName) {
  const targetCode = normalizeCode(rawCode);
  if (!targetCode) {
    $("join-submit").disabled = false;
    $("join-error").textContent = "Enter a valid room code and your name.";
    return;
  }
  intentionalLeave = false;
  connectClientToHost(targetCode, guestName, false);
}

function recoverConnection() {
  if (intentionalLeave || !room || !player) return;
  if (isHost) {
    const targetCode = room.code;
    if (!peer || peer.destroyed) {
      createHostRoom(player.name, targetCode);
    } else if (peer.disconnected) {
      try { peer.reconnect(); } catch {}
    }
  } else {
    if (!peer || peer.destroyed) {
      connectClientToHost(room.code, player.name, true);
    } else if (peer.disconnected) {
      try { peer.reconnect(); } catch {}
    } else if (!hostConn || !hostConn.open) {
      connectClientToHost(room.code, player.name, true);
    }
  }
}

setInterval(recoverConnection, 4000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    recoverConnection();
  }
});

function tapRow() {
  if (!room || !player || tapLock) return;
  if (room.game?.winner || !room.players?.A || !room.players?.B) return;
  tapLock = true;
  if (isHost) {
    applyRowTap(player.slot);
  } else {
    sendToHost({ type: "row-tap" });
  }
  tapLock = false;
}

function resetRace() {
  if (!room || !player) return;
  if (!isHost) {
    toast("Only the room creator can start a new race.");
    return;
  }
  applyResetRace();
  toast("A new race is ready!");
}

async function shareRoom() {
  if (!room) return;
  const url = new URL(location.href);
  url.search = `?code=${encodeURIComponent(room.code)}`;
  url.hash = "";
  const shareData = {
    title: "Join my Two2Play room",
    text: `Join my room on Two2Play. Room code: ${room.code.toUpperCase()}`,
    url: url.toString()
  };
  try {
    if (navigator.share) {
      await navigator.share(shareData);
    } else {
      await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`);
      toast("Room invite link copied!");
    }
  } catch (e) {
    if (e.name !== "AbortError") {
      try {
        await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`);
        toast("Invite link copied to clipboard.");
      } catch {
        toast(`Room code: ${room.code.toUpperCase()}`);
      }
    }
  }
}

function leaveRoom(silent = false) {
  intentionalLeave = true;
  if (isHost) {
    const payload = { type: "room-closed" };
    Object.values(clientConns).forEach(conn => {
      if (conn && conn.open) {
        try { conn.send(payload); } catch {}
      }
    });
  } else {
    sendToHost({ type: "leave-room" });
  }

  cleanupPeer(true);
  clearSession();
  room = null;
  player = null;
  isHost = false;
  lastSeenLaunchId = 0;
  setConnection("Not connected");
  if (location.search || location.hash) {
    history.replaceState({}, "", location.pathname);
  }
  showScreen("home");
  if (!silent) toast("Left the room.");
}

$("go-create").addEventListener("click", () => {
  $("name-eyebrow").textContent = "CREATE A ROOM";
  $("name-heading").textContent = "What should we call you?";
  $("name-error").textContent = "";
  $("player-name").value = "";
  showScreen("name");
});

$("go-join").addEventListener("click", () => {
  $("join-code").value = getInviteCode();
  $("join-name").value = "";
  $("join-error").textContent = "";
  showScreen("join");
});

document.querySelectorAll("[data-back]").forEach(btn => {
  btn.addEventListener("click", () => showScreen(btn.dataset.back));
});

$("name-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("player-name").value.trim();
  if (!name) return;
  $("name-submit").disabled = true;
  createHostRoom(name);
});

$("join-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const code = normalizeCode($("join-code").value);
  const name = $("join-name").value.trim();
  $("join-error").textContent = "";
  if (!code || !name) {
    $("join-error").textContent = "Enter the room code and your name.";
    return;
  }
  $("join-submit").disabled = true;
  joinHostRoom(code, name);
});

$("share-room").addEventListener("click", shareRoom);
$("leave-room").addEventListener("click", () => leaveRoom(false));
$("open-rowing").addEventListener("click", () => {
  if (isHost) {
    openSelectedGameAsHost("rowing");
  } else {
    showScreen("rowing");
    renderRoom();
  }
});
$("back-to-games").addEventListener("click", () => showScreen("games"));
$("row-button").addEventListener("click", tapRow);
$("reset-race").addEventListener("click", resetRace);

const inviteCode = getInviteCode();
if (inviteCode) {
  $("join-code").value = inviteCode;
  $("join-name").value = "";
  $("join-error").textContent = "";
  showScreen("join");
  setTimeout(() => $("join-name").focus(), 50);
} else {
  showScreen("home");
}
