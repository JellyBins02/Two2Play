// Two2Play - Core Room, Lobby & PeerJS (WebRTC) Sync Engine
// Individual mini-games live in ./games/ and plug into this core via the GAME_MODULES registry.

import { rowingGame } from "./games/rowing.js";
import { flappyGame } from "./games/flappy.js";
import { kitchenGame } from "./games/kitchen.js";

const GAME_MODULES = {
  [rowingGame.id]: rowingGame,
  [flappyGame.id]: flappyGame,
  [kitchenGame.id]: kitchenGame
};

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
const baseScreens = ["home", "name", "join", "games"];
const allScreens = [...baseScreens, ...Object.keys(GAME_MODULES)];

let room = null;
let player = null;
let isHost = false;
let peer = null;
let myPeerId = null;
let hostConn = null;
let clientConns = {};
let joinTimeout = null;
let toastTimer = null;
let lastSeenLaunchId = 0;
let intentionalLeave = false;
let announcedRoundKey = null;

function showScreen(name) {
  allScreens.forEach(s => {
    const el = $(`screen-${s}`);
    if (el) el.classList.toggle("active", s === name);
  });
  if (name === "games" || GAME_MODULES[name]) {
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
  return normalizeCode(location.hash.replace(/^#/, ""));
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

function stopAllGames() {
  Object.values(GAME_MODULES).forEach(mod => {
    if (typeof mod.stop === "function") mod.stop();
  });
}

function closeWinnerModal() {
  if (typeof Swal !== "undefined" && Swal.isVisible()) {
    Swal.close();
  }
}

function cleanupPeer(destroyPeer = true) {
  clearTimeout(joinTimeout);
  joinTimeout = null;
  stopAllGames();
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
  checkWinnerPopup();
}

function sendGameAction(gameId, actionType, data = {}) {
  if (!room || !player) return;
  const mod = GAME_MODULES[gameId];
  if (!mod) return;

  if (isHost) {
    const changed = mod.onAction({
      room,
      slot: player.slot,
      actionType,
      data,
      broadcast: broadcastRoom
    });
    if (changed) broadcastRoom();
  } else if (hostConn && hostConn.open) {
    hostConn.send({
      type: "game-action",
      gameId,
      actionType,
      data
    });
  }
}

// Mount each game's HTML & event listeners into its dedicated <section>
function initGameModules() {
  const listEl = $("games-list");
  const modules = Object.values(GAME_MODULES);
  $("games-count").textContent = String(modules.length).padStart(2, "0");

  listEl.innerHTML = modules.map(mod => mod.renderCard()).join("");

  modules.forEach(mod => {
    const cardBtn = listEl.querySelector(`[data-game="${mod.id}"]`);
    if (cardBtn) {
      cardBtn.addEventListener("click", () => {
        if (isHost) {
          openSelectedGameAsHost(mod.id);
        } else {
          toast("Only the room host can pick the game.");
        }
      });
    }

    const container = $(`screen-${mod.id}`);
    if (container && typeof mod.mount === "function") {
      mod.mount(container, {
        sendAction: (actionType, data) => sendGameAction(mod.id, actionType, data),
        onBackToLobby: () => {
          if (isHost) {
            returnRoomToHomeAsHost();
          } else {
            toast("Only the room host can switch games.");
          }
        },
        getContext: () => ({ room, player, isHost })
      });
    }
  });
}

function renderLobbyPermissions() {
  const gameButtons = document.querySelectorAll(".game-card");
  gameButtons.forEach(btn => {
    btn.classList.toggle("guest-locked", !isHost);
  });
  const sub = $("lobby-subtitle");
  if (sub) {
    sub.textContent = isHost
      ? "Tap a game below to start it on both devices."
      : "Waiting for the room host to pick a game…";
  }
}

function renderRoom() {
  if (!room) return;
  $("visible-room-code").textContent = room.code.toUpperCase();
  const a = room.players?.A;
  const b = room.players?.B;

  $("room-players").textContent = b
    ? `${a?.name || "Player A"} and ${b.name} are hanging out in the room.`
    : `Waiting for your partner… ${a?.name || "Player A"} is here.`;

  renderLobbyPermissions();

  const selectedId = room.game?.selected;
  if (selectedId && GAME_MODULES[selectedId]) {
    GAME_MODULES[selectedId].render({ room, player, isHost });
  }
}

function getOutcomeDisplay(outcome) {
  if (outcome.title) {
    return {
      title: outcome.title,
      icon: outcome.icon || "success"
    };
  }
  if (outcome.winner === "TIE") {
    return { title: "It's a Tie!", icon: "info" };
  }
  if (outcome.winner === "TEAM") {
    return { title: "Great Teamwork!", icon: "success" };
  }
  const winnerName = room?.players?.[outcome.winner]?.name || "A player";
  return { title: `${winnerName} Wins!`, icon: "success" };
}

function checkWinnerPopup() {
  if (!room || !room.game?.selected) return;
  const mod = GAME_MODULES[room.game.selected];
  if (!mod) return;

  const outcome = mod.getOutcome(room);
  if (!outcome || !outcome.winner) {
    announcedRoundKey = null;
    closeWinnerModal();
    return;
  }

  const roundKey = `${mod.id}-${room.game.launchId}-${room.game.round || 1}-${outcome.winner}`;
  if (announcedRoundKey === roundKey) return;
  announcedRoundKey = roundKey;

  const { title, icon } = getOutcomeDisplay(outcome);
  const subtitle = outcome.subtitle || "";

  if (typeof Swal === "undefined") {
    toast(title);
    return;
  }

  if (isHost) {
    Swal.fire({
      title,
      text: subtitle,
      icon,
      showCancelButton: true,
      confirmButtonText: "Play again",
      cancelButtonText: "Back to home",
      allowOutsideClick: false,
      allowEscapeKey: false,
      background: "#fffaf3",
      color: "#2d2622",
      confirmButtonColor: "#d96b52",
      cancelButtonColor: "#7a8c82"
    }).then((result) => {
      if (!isHost || !room) return;
      if (result.isConfirmed) {
        restartCurrentGameAsHost();
      } else if (result.dismiss === Swal.DismissReason.cancel) {
        returnRoomToHomeAsHost();
      }
    });
  } else {
    Swal.fire({
      title,
      html: `<p style="margin:0 0 8px">${subtitle}</p><small style="color:#7d736b">Waiting for the room owner to play again or return home…</small>`,
      icon,
      showConfirmButton: false,
      showCancelButton: false,
      allowOutsideClick: false,
      allowEscapeKey: false,
      background: "#fffaf3",
      color: "#2d2622"
    });
  }
}

function openSelectedGameAsHost(gameId) {
  const mod = GAME_MODULES[gameId];
  if (!isHost || !room || !mod) return;

  stopAllGames();
  closeWinnerModal();
  announcedRoundKey = null;

  const nextLaunchId = Number(room.game?.launchId || 0) + 1;
  room.game = {
    selected: gameId,
    launchId: nextLaunchId,
    round: 1
  };
  room[gameId] = mod.createInitialState();

  broadcastRoom();
  showScreen(gameId);
}

function restartCurrentGameAsHost() {
  const selectedId = room?.game?.selected;
  const mod = GAME_MODULES[selectedId];
  if (!isHost || !room || !mod) return;

  stopAllGames();
  closeWinnerModal();
  announcedRoundKey = null;

  room.game.round = Number(room.game.round || 1) + 1;
  room[selectedId] = mod.createInitialState();

  broadcastRoom();
  showScreen(selectedId);
}

function returnRoomToHomeAsHost() {
  if (!isHost || !room) return;
  stopAllGames();
  closeWinnerModal();
  announcedRoundKey = null;

  room.game = {
    selected: null,
    launchId: Number(room.game?.launchId || 0) + 1,
    round: 1
  };
  broadcastRoom();
  showScreen("games");
}

function syncClientToHostScreen() {
  if (isHost || !room?.game) return;
  const launchId = Number(room.game.launchId || 0);
  if (launchId > 0 && launchId !== lastSeenLaunchId) {
    lastSeenLaunchId = launchId;
    closeWinnerModal();
    announcedRoundKey = null;
    const selected = room.game.selected;
    if (selected && GAME_MODULES[selected]) {
      showScreen(selected);
    } else {
      showScreen("games");
    }
  }
}

function handleHostMessage(conn, msg) {
  if (!isHost || !room || !msg) return;

  if (msg.type === "join-request") {
    const joinerName = String(msg.name || "").trim().slice(0, 18);
    if (!joinerName) {
      conn.send({ type: "join-error", message: "Please enter a valid nickname." });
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

  if (msg.type === "game-action") {
    const slot = room.players?.B?.peerId === conn.peer ? "B" : null;
    const mod = GAME_MODULES[msg.gameId];
    if (slot && mod && room.game?.selected === msg.gameId) {
      const changed = mod.onAction({
        room,
        slot,
        actionType: msg.actionType,
        data: msg.data || {},
        broadcast: broadcastRoom
      });
      if (changed) broadcastRoom();
    }
    return;
  }

  if (msg.type === "leave-room") {
    if (room.players?.B?.peerId === conn.peer) {
      stopAllGames();
      closeWinnerModal();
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
    const selected = room?.game?.selected;
    if (selected && GAME_MODULES[selected] && lastSeenLaunchId > 0) {
      showScreen(selected);
    } else {
      showScreen("games");
    }
    checkWinnerPopup();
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
    syncClientToHostScreen();
    checkWinnerPopup();
    return;
  }

  if (msg.type === "room-closed") {
    closeWinnerModal();
    toast("The room owner closed this room.");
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
    const activeRoomScreens = ["games", ...Object.keys(GAME_MODULES)];
    const inActiveRoom = activeRoomScreens.some(s => $(`screen-${s}`)?.classList.contains("active"));
    if (!inActiveRoom) {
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
        stopAllGames();
        closeWinnerModal();
        delete room.players.B;
        room.status = "waiting";
        toast("Your partner disconnected.");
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
      game: { selected: null, launchId: 0, round: 1 }
    };
    Object.values(GAME_MODULES).forEach(mod => {
      room[mod.id] = mod.createInitialState();
    });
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
        setConnection("Ready");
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
        setConnection("Ready");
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
        setConnection("Ready");
        $("join-error").textContent = "Unable to connect to the host. Check the room code.";
      }
    });
  });

  peer.on("error", (err) => {
    if (intentionalLeave) return;
    clearTimeout(joinTimeout);
    if (!room) {
      $("join-submit").disabled = false;
      setConnection("Ready");
      if (err.type === "peer-unavailable") {
        $("join-error").textContent = "Room not found or the host isn't online. Check the code and try again.";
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
    $("join-error").textContent = "Enter a valid room code and your nickname.";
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

async function shareRoom() {
  if (!room) return;
  const url = new URL(location.href);
  url.search = `?code=${encodeURIComponent(room.code)}`;
  url.hash = "";
  const shareData = {
    title: "Join my Two2Play room",
    text: `Come play with me on Two2Play! Room code: ${room.code.toUpperCase()}`,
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
  closeWinnerModal();
  if (isHost) {
    const payload = { type: "room-closed" };
    Object.values(clientConns).forEach(conn => {
      if (conn && conn.open) {
        try { conn.send(payload); } catch {}
      }
    });
  } else if (hostConn && hostConn.open) {
    try { hostConn.send({ type: "leave-room" }); } catch {}
  }

  cleanupPeer(true);
  clearSession();
  room = null;
  player = null;
  isHost = false;
  lastSeenLaunchId = 0;
  announcedRoundKey = null;
  setConnection("Ready");
  if (location.search || location.hash) {
    history.replaceState({}, "", location.pathname);
  }
  showScreen("home");
  if (!silent) toast("Left the room.");
}

// Initialize modular games & core navigation listeners
initGameModules();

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
    $("join-error").textContent = "Enter the room code and your nickname.";
    return;
  }
  $("join-submit").disabled = true;
  joinHostRoom(code, name);
});

$("share-room").addEventListener("click", shareRoom);
$("leave-room").addEventListener("click", () => leaveRoom(false));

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
