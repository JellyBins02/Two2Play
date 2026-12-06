// Kitchen Rush — Cooperative 2-Player Order Assembly Game
// Player A handles Prep stations (Brew & Toast), Player B handles Finish stations (Top & Plate).
// Neither player can finish an order alone; both must coordinate steps in sequence before time runs out.

const ROUND_SECONDS = 60;
const GOAL_ORDERS = 6;

const STATIONS = {
  brew:  { id: "brew",  label: "Brew",  icon: "☕", owner: "A" },
  toast: { id: "toast", label: "Toast", icon: "🥐", owner: "A" },
  top:   { id: "top",   label: "Top",   icon: "🍓", owner: "B" },
  plate: { id: "plate", label: "Plate", icon: "🍽️", owner: "B" }
};

const RECIPES = [
  { name: "Morning Latte Combo",   steps: ["brew", "top", "plate"] },
  { name: "Warm Berry Pastry",     steps: ["toast", "top", "plate"] },
  { name: "Cozy Brunch Set",       steps: ["brew", "toast", "top", "plate"] },
  { name: "Double Espresso Plate", steps: ["brew", "brew", "plate"] },
  { name: "Sweet Croissant Box",   steps: ["toast", "top", "toast", "plate"] },
  { name: "Sunday Cafe Special",   steps: ["brew", "toast", "plate"] }
];

let countdownTimer = null;

function stopTimer() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function pickRecipe(excludeName = "") {
  const pool = RECIPES.filter(r => r.name !== excludeName);
  return pool[Math.floor(Math.random() * pool.length)] || RECIPES[0];
}

function tickRound(room, broadcast) {
  if (!room || room.game?.selected !== "kitchen") {
    stopTimer();
    return;
  }
  const k = room.kitchen;
  if (!k || !k.started || k.winner || !room.players?.A || !room.players?.B) {
    if (k?.winner) stopTimer();
    return;
  }

  k.timeLeft = Math.max(0, Number(k.timeLeft || 0) - 1);
  if (k.timeLeft === 0) {
    k.winner = k.completed >= k.goal ? "TEAM" : "TIMEUP";
    stopTimer();
  }
  broadcast();
}

export const kitchenGame = {
  id: "kitchen",

  createInitialState() {
    const first = pickRecipe();
    return {
      started: false,
      timeLeft: ROUND_SECONDS,
      goal: GOAL_ORDERS,
      completed: 0,
      mistakes: 0,
      recipe: first,
      stepIndex: 0,
      feedback: "Tap your station when it's your turn in the order!",
      winner: null
    };
  },

  renderCard() {
    return `
      <button id="open-kitchen" class="game-card" data-game="kitchen">
        <div class="game-art kitchen-art" aria-hidden="true">
          <span class="plate-circle"></span>
          <span class="dish-dot coral"></span>
          <span class="dish-dot sage"></span>
        </div>
        <div class="game-copy">
          <span class="game-tag">CO-OP · TEAMWORK</span>
          <strong>Kitchen Rush</strong>
          <small>Prep &amp; plate orders together before the timer runs out.</small>
        </div>
        <span class="game-arrow">→</span>
      </button>
    `;
  },

  mount(container, api) {
    container.innerHTML = `
      <button class="back-button" id="kitchen-back-btn">← All games</button>
      <div class="race-heading compact-heading">
        <div class="eyebrow">CO-OP · KITCHEN RUSH</div>
        <h2>Cook together.</h2>
        <p id="kitchen-message" class="muted">Waiting for both chefs…</p>
      </div>

      <div class="kitchen-hud">
        <div class="hud-pill">
          <span class="tiny-label">ORDERS</span>
          <strong id="kitchen-score">0 / 6</strong>
        </div>
        <div class="hud-pill">
          <span class="tiny-label">TIME LEFT</span>
          <strong id="kitchen-timer">60s</strong>
        </div>
      </div>

      <div class="order-ticket">
        <div class="ticket-top">
          <span class="tiny-label">CURRENT ORDER</span>
          <span id="kitchen-turn-badge" class="turn-badge">READY</span>
        </div>
        <h3 id="kitchen-recipe-name">Morning Latte Combo</h3>
        <div id="kitchen-steps" class="recipe-steps"></div>
        <p id="kitchen-feedback" class="ticket-feedback">Follow the steps from left to right.</p>
      </div>

      <div class="race-controls">
        <div class="race-status-row">
          <span id="kitchen-role-hint">YOUR STATION</span>
          <span id="kitchen-role">CHEF</span>
        </div>
        <div id="kitchen-buttons" class="kitchen-buttons"></div>
        <p class="race-hint" id="kitchen-partner-hint">Each chef handles 2 stations—watch whose step is next!</p>
      </div>
    `;

    container.querySelector("#kitchen-back-btn").addEventListener("click", () => {
      api.onBackToLobby();
    });

    container.querySelector("#kitchen-buttons").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-station]");
      if (!btn || btn.disabled) return;
      const { room, player } = api.getContext();
      if (!room || !player || room.kitchen?.winner) return;
      api.sendAction("station", { station: btn.dataset.station });
    });
  },

  onAction({ room, slot, actionType, data, broadcast }) {
    if (actionType !== "station" || room?.game?.selected !== "kitchen") return false;
    if (!room.players?.A || !room.players?.B) return false;

    const k = room.kitchen;
    if (!k || k.winner) return false;

    const stationId = data?.station;
    const station = STATIONS[stationId];
    if (!station || station.owner !== slot) return false;

    if (!k.started) {
      k.started = true;
      stopTimer();
      countdownTimer = setInterval(() => tickRound(room, broadcast), 1000);
    }

    const expectedStationId = k.recipe?.steps?.[k.stepIndex];
    const actorName = room.players?.[slot]?.name || (slot === "A" ? "Player A" : "Player B");

    if (stationId === expectedStationId) {
      k.stepIndex += 1;
      if (k.stepIndex >= k.recipe.steps.length) {
        k.completed += 1;
        if (k.completed >= k.goal) {
          k.winner = "TEAM";
          k.feedback = `${actorName} plated the final order!`;
          stopTimer();
        } else {
          const nextRecipe = pickRecipe(k.recipe.name);
          k.feedback = `Order served! Next up: ${nextRecipe.name}`;
          k.recipe = nextRecipe;
          k.stepIndex = 0;
        }
      } else {
        const nextSt = STATIONS[k.recipe.steps[k.stepIndex]];
        const nextChef = room.players?.[nextSt.owner]?.name || `Player ${nextSt.owner}`;
        k.feedback = `${station.icon} ${station.label} done! ${nextChef}'s turn (${nextSt.label}).`;
      }
    } else {
      k.mistakes += 1;
      k.stepIndex = 0;
      const firstSt = STATIONS[k.recipe.steps[0]];
      k.feedback = `Oops! ${actorName} tapped ${station.label} out of order — restart from ${firstSt.label}.`;
    }

    return true;
  },

  render({ room, player }) {
    if (!room) return;
    const a = room.players?.A;
    const b = room.players?.B;
    const k = room.kitchen || this.createInitialState();
    const bothReady = !!a && !!b;
    const finished = !!k.winner;
    const mineSlot = player?.slot || "A";

    document.getElementById("kitchen-score").textContent = `${k.completed} / ${k.goal}`;
    document.getElementById("kitchen-timer").textContent = `${k.timeLeft}s`;
    document.getElementById("kitchen-recipe-name").textContent = k.recipe?.name || "Order";
    document.getElementById("kitchen-feedback").textContent = k.feedback || "";

    const steps = k.recipe?.steps || [];
    const activeStepId = steps[k.stepIndex];
    const activeStation = STATIONS[activeStepId];

    document.getElementById("kitchen-steps").innerHTML = steps.map((stId, idx) => {
      const st = STATIONS[stId];
      const done = idx < k.stepIndex;
      const current = idx === k.stepIndex && !finished;
      const ownerBadge = st.owner === "A" ? "coral" : "sky";
      return `
        <div class="step-chip ${done ? "done" : ""} ${current ? "current" : ""}">
          <span class="step-icon">${done ? "✓" : st.icon}</span>
          <span class="step-name">${st.label}</span>
          <span class="step-owner ${ownerBadge}">${st.owner === "A" ? (a?.name || "P1") : (b?.name || "P2")}</span>
        </div>
      `;
    }).join("");

    const turnBadge = document.getElementById("kitchen-turn-badge");
    if (!bothReady) {
      turnBadge.textContent = "WAITING";
      turnBadge.className = "turn-badge";
    } else if (finished) {
      turnBadge.textContent = k.winner === "TEAM" ? "COMPLETED" : "TIME'S UP";
      turnBadge.className = "turn-badge";
    } else if (activeStation) {
      const isMyTurn = activeStation.owner === mineSlot;
      const turnOwnerName = room.players?.[activeStation.owner]?.name || "Partner";
      turnBadge.textContent = isMyTurn ? "YOUR TURN" : `${turnOwnerName.toUpperCase()}'S TURN`;
      turnBadge.className = `turn-badge ${isMyTurn ? "my-turn" : "partner-turn"}`;
    }

    document.getElementById("kitchen-message").textContent = finished
      ? k.winner === "TEAM"
        ? `Amazing teamwork! All ${k.goal} orders served with ${k.timeLeft}s to spare.`
        : `Time ran out at ${k.completed} of ${k.goal} orders.`
      : bothReady
        ? k.started
          ? "Coordinate your steps to finish all orders!"
          : "Tap the first step in the ticket to start the clock!"
        : "Waiting for both chefs to enter the kitchen…";

    const roleTitle = mineSlot === "A" ? "PREP CHEF (BREW & TOAST)" : "PLATING CHEF (TOP & PLATE)";
    document.getElementById("kitchen-role-hint").textContent = roleTitle;
    document.getElementById("kitchen-role").textContent = player
      ? `${player.name.toUpperCase()} · ${mineSlot === "A" ? "CORAL" : "SKY"}`
      : "CHEF";

    // Render ONLY the current player's two stations on their screen
    const myStations = Object.values(STATIONS).filter(st => st.owner === mineSlot);
    const btnContainer = document.getElementById("kitchen-buttons");
    const isBlue = mineSlot === "B";

    btnContainer.innerHTML = myStations.map(st => `
      <button
        type="button"
        class="action-button station-btn ${isBlue ? "blue" : ""}"
        data-station="${st.id}"
        ${!bothReady || finished || !player ? "disabled" : ""}
      >
        <span class="station-btn-icon">${st.icon}</span>
        <span>${st.label.toUpperCase()}</span>
      </button>
    `).join("");
  },

  getOutcome(room) {
    const k = room?.kitchen;
    if (!k?.winner) return null;
    if (k.winner === "TEAM") {
      return {
        winner: "TEAM",
        title: "Kitchen Victory!",
        icon: "success",
        subtitle: `You served all ${k.goal} orders together with ${k.timeLeft}s left!`
      };
    }
    return {
      winner: "TIMEUP",
      title: "Time's Up!",
      icon: "info",
      subtitle: `You completed ${k.completed} of ${k.goal} orders together. Try another shift?`
    };
  },

  stop() {
    stopTimer();
  }
};
