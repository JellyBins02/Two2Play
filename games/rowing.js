// Rowing Race game module (isolated from core room sync and other mini-games)

let tapLock = false;

export const rowingGame = {
  id: "rowing",

  createInitialState() {
    return {
      red: 0,
      blue: 0,
      winner: null
    };
  },

  renderCard() {
    return `
      <button id="open-rowing" class="game-card" data-game="rowing">
        <div class="game-art rowing-art" aria-hidden="true">
          <span class="red-boat">▰</span>
          <span class="blue-boat">▰</span>
          <span class="water-line"></span>
        </div>
        <div class="game-copy">
          <span class="game-tag">SPRINT · TAP RACE</span>
          <strong>Rowing Race</strong>
          <small>Paddle fast side by side to the finish line.</small>
        </div>
        <span class="game-arrow">→</span>
      </button>
    `;
  },

  mount(container, api) {
    container.innerHTML = `
      <button class="back-button" id="rowing-back-btn">← All games</button>
      <div class="race-heading">
        <div class="eyebrow">ROWING RACE</div>
        <h2>Ready, set, row.</h2>
        <p id="race-message" class="muted">Waiting for both players…</p>
      </div>
      <div class="race-track">
        <div class="finish-label">FINISH</div>
        <div class="lane">
          <div class="lane-name"><span class="player-dot red"></span><span id="red-player-name">Player A</span></div>
          <div class="track"><div id="red-progress" class="progress red-progress"></div><span id="red-boat" class="boat red-boat-icon">🚣</span></div>
          <div id="red-percent" class="percent">0%</div>
        </div>
        <div class="lane">
          <div class="lane-name"><span class="player-dot blue"></span><span id="blue-player-name">Player B</span></div>
          <div class="track"><div id="blue-progress" class="progress blue-progress"></div><span id="blue-boat" class="boat blue-boat-icon">🚣</span></div>
          <div id="blue-percent" class="percent">0%</div>
        </div>
      </div>
      <div class="race-controls">
        <div class="race-status-row"><span id="race-countdown">Waiting for players</span><span id="race-role">YOUR BOAT</span></div>
        <button id="row-button" class="action-button" disabled>WAITING…</button>
        <p class="race-hint">Tap your paddle button as fast as you can.</p>
      </div>
    `;

    container.querySelector("#rowing-back-btn").addEventListener("click", () => {
      api.onBackToLobby();
    });

    container.querySelector("#row-button").addEventListener("click", () => {
      const { room, player } = api.getContext();
      if (!room || !player || tapLock) return;
      if (room.rowing?.winner || !room.players?.A || !room.players?.B) return;
      tapLock = true;
      api.sendAction("tap");
      tapLock = false;
    });
  },

  onAction({ room, slot, actionType }) {
    if (actionType !== "tap" || !room?.rowing) return false;
    if (room.rowing.winner || !room.players?.A || !room.players?.B) return false;

    const key = slot === "A" ? "red" : "blue";
    const nextVal = Math.min(100, Number(room.rowing[key] || 0) + 1.25);
    room.rowing[key] = nextVal;
    if (nextVal >= 100) {
      room.rowing.winner = slot;
    }
    return true;
  },

  render({ room, player }) {
    if (!room) return;
    const a = room.players?.A;
    const b = room.players?.B;
    const state = room.rowing || this.createInitialState();

    document.getElementById("red-player-name").textContent = a?.name || "Player A";
    document.getElementById("blue-player-name").textContent = b?.name || "Player B";

    const red = Number(state.red || 0);
    const blue = Number(state.blue || 0);

    document.getElementById("red-progress").style.width = `${red}%`;
    document.getElementById("blue-progress").style.width = `${blue}%`;
    document.getElementById("red-boat").style.left = `calc(${Math.min(red, 100)}% - 7px)`;
    document.getElementById("blue-boat").style.left = `calc(${Math.min(blue, 100)}% - 7px)`;
    document.getElementById("red-percent").textContent = `${Math.round(red)}%`;
    document.getElementById("blue-percent").textContent = `${Math.round(blue)}%`;

    const bothReady = !!a && !!b;
    const finished = !!state.winner;

    document.getElementById("race-message").textContent = finished
      ? `${room.players[state.winner]?.name || "A player"} wins!`
      : bothReady
        ? "Both players are in. Start rowing!"
        : "Waiting for both players…";

    document.getElementById("race-countdown").textContent = finished
      ? "RACE FINISHED"
      : bothReady
        ? "RACE IS ON"
        : "WAITING FOR PLAYER";

    const mine = player?.slot === "A" ? "red" : "blue";
    document.getElementById("race-role").textContent = player
      ? `${player.name.toUpperCase()} · ${mine.toUpperCase()} BOAT`
      : "YOUR BOAT";

    const button = document.getElementById("row-button");
    button.classList.toggle("blue", mine === "blue");
    button.disabled = !bothReady || finished || !player;
    button.textContent = finished ? "FINISH!" : bothReady ? "ROW!" : "WAITING…";
  },

  getOutcome(room) {
    const winner = room?.rowing?.winner;
    if (!winner) return null;
    return {
      winner,
      subtitle: "First boat across the finish line!"
    };
  },

  stop() {
    tapLock = false;
  }
};
