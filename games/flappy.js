// Flappy Duo game module (isolated physics, canvas rendering, and controls)

const FLAPPY_W = 320;
const FLAPPY_H = 400;
const BIRD_X = 76;
const BIRD_R = 13;
const PIPE_W = 46;
const PIPE_GAP = 122;
const PIPE_SPEED = 2.4;
const PIPE_SPAWN_FRAMES = 92;
const GRAVITY = 0.34;
const FLAP_VELOCITY = -6.1;

let loopTimer = null;

function stopLoop() {
  if (loopTimer) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
}

function drawPane(canvasId, slot, flappyState) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const bird = flappyState?.[slot] || { y: 185, vy: 0, alive: true, score: 0 };
  const pipes = flappyState?.pipes || [];
  const isRed = slot === "A";

  // Warm sunset-pastel sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, FLAPPY_H);
  sky.addColorStop(0, "#fdf6ec");
  sky.addColorStop(0.7, "#f7e6d4");
  sky.addColorStop(1, "#edd3bc");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, FLAPPY_W, FLAPPY_H);

  // Soft decorative hills
  ctx.fillStyle = "rgba(122, 158, 138, 0.18)";
  ctx.beginPath();
  ctx.arc(70, FLAPPY_H - 18, 95, Math.PI, 0);
  ctx.arc(240, FLAPPY_H - 18, 115, Math.PI, 0);
  ctx.fill();

  // Pipes
  pipes.forEach(p => {
    const topH = p.gapY - PIPE_GAP / 2;
    const botY = p.gapY + PIPE_GAP / 2;
    const botH = FLAPPY_H - 28 - botY;

    ctx.fillStyle = "#6c9a8b";
    ctx.strokeStyle = "#4d7467";
    ctx.lineWidth = 2;

    if (topH > 0) {
      ctx.beginPath();
      ctx.roundRect(p.x, -4, PIPE_W, topH + 4, [0, 0, 8, 8]);
      ctx.fill();
      ctx.stroke();
    }
    if (botH > 0) {
      ctx.beginPath();
      ctx.roundRect(p.x, botY, PIPE_W, botH, [8, 8, 0, 0]);
      ctx.fill();
      ctx.stroke();
    }
  });

  // Cozy ground strip
  ctx.fillStyle = "#d9c2a8";
  ctx.fillRect(0, FLAPPY_H - 28, FLAPPY_W, 28);
  ctx.fillStyle = "#87a896";
  ctx.fillRect(0, FLAPPY_H - 32, FLAPPY_W, 6);

  // Bird
  ctx.save();
  ctx.translate(BIRD_X, bird.y);
  const tilt = Math.max(-0.45, Math.min(0.65, (bird.vy || 0) * 0.07));
  ctx.rotate(tilt);

  ctx.fillStyle = bird.alive ? (isRed ? "#e06d53" : "#4b89ac") : "#9ca3af";
  ctx.beginPath();
  ctx.arc(0, 0, BIRD_R, 0, Math.PI * 2);
  ctx.fill();

  // Wing
  ctx.fillStyle = bird.alive ? (isRed ? "#f4a28c" : "#89bdd8") : "#cbd5e1";
  ctx.beginPath();
  ctx.ellipse(-3, 2, 7, 4.5, -0.3, 0, Math.PI * 2);
  ctx.fill();

  // Eye
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(5, -3.5, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2b2623";
  ctx.beginPath();
  ctx.arc(6, -3.5, 1.8, 0, Math.PI * 2);
  ctx.fill();

  // Beak
  ctx.fillStyle = "#f2b84b";
  ctx.beginPath();
  ctx.moveTo(11, -1);
  ctx.lineTo(18, 2);
  ctx.lineTo(11, 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  if (!bird.alive) {
    ctx.fillStyle = "rgba(45, 37, 32, 0.58)";
    ctx.fillRect(0, 0, FLAPPY_W, FLAPPY_H);
    ctx.fillStyle = "#fffaf3";
    ctx.font = "800 18px Manrope, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CRASHED!", FLAPPY_W / 2, FLAPPY_H / 2 - 4);
    ctx.font = "600 12px 'DM Sans', sans-serif";
    ctx.fillText(`Score: ${bird.score}`, FLAPPY_W / 2, FLAPPY_H / 2 + 18);
  } else if (!flappyState?.started) {
    ctx.fillStyle = "rgba(45, 37, 32, 0.72)";
    ctx.font = "700 13px 'DM Sans', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Tap FLAP to lift off!", FLAPPY_W / 2, 54);
  }
}

function stepPhysics(room, broadcast) {
  if (!room || room.game?.selected !== "flappy") {
    stopLoop();
    return;
  }
  const f = room.flappy;
  if (!f || !f.started || f.winner || !room.players?.A || !room.players?.B) {
    if (f?.winner) stopLoop();
    return;
  }

  f.tick += 1;

  if (f.tick === 1 || f.tick % PIPE_SPAWN_FRAMES === 0) {
    const minGapY = 85;
    const maxGapY = FLAPPY_H - 28 - 85;
    const gapY = Math.floor(minGapY + Math.random() * (maxGapY - minGapY));
    f.pipes.push({ x: FLAPPY_W + 10, gapY, scoredA: false, scoredB: false });
  }

  f.pipes.forEach(p => {
    p.x -= PIPE_SPEED;
  });
  f.pipes = f.pipes.filter(p => p.x + PIPE_W > -20);

  ["A", "B"].forEach(slot => {
    const bird = f[slot];
    if (!bird || !bird.alive) return;

    bird.vy += GRAVITY;
    bird.y += bird.vy;

    if (bird.y - BIRD_R < 0) {
      bird.y = BIRD_R;
      bird.vy = 0;
    }
    if (bird.y + BIRD_R >= FLAPPY_H - 32) {
      bird.y = FLAPPY_H - 32 - BIRD_R;
      bird.alive = false;
      return;
    }

    for (const p of f.pipes) {
      const withinX = BIRD_X + BIRD_R - 2 > p.x && BIRD_X - BIRD_R + 2 < p.x + PIPE_W;
      if (withinX) {
        const topLimit = p.gapY - PIPE_GAP / 2;
        const botLimit = p.gapY + PIPE_GAP / 2;
        if (bird.y - BIRD_R + 2 < topLimit || bird.y + BIRD_R - 2 > botLimit) {
          bird.alive = false;
          return;
        }
      }
      const scoreFlag = slot === "A" ? "scoredA" : "scoredB";
      if (!p[scoreFlag] && p.x + PIPE_W < BIRD_X) {
        p[scoreFlag] = true;
        bird.score += 1;
      }
    }
  });

  if (!f.A.alive && !f.B.alive) {
    f.winner = f.A.score > f.B.score ? "A" : f.B.score > f.A.score ? "B" : "TIE";
    stopLoop();
  } else if (!f.A.alive && f.B.alive) {
    f.winner = "B";
    stopLoop();
  } else if (!f.B.alive && f.A.alive) {
    f.winner = "A";
    stopLoop();
  }

  broadcast();
}

export const flappyGame = {
  id: "flappy",

  createInitialState() {
    return {
      tick: 0,
      started: false,
      pipes: [],
      A: { y: 185, vy: 0, alive: true, score: 0 },
      B: { y: 185, vy: 0, alive: true, score: 0 },
      winner: null
    };
  },

  renderCard() {
    return `
      <button id="open-flappy" class="game-card" data-game="flappy">
        <div class="game-art flappy-art" aria-hidden="true">
          <span class="pipe-top"></span>
          <span class="pipe-bottom"></span>
          <span class="bird-dot red"></span>
          <span class="bird-dot blue"></span>
        </div>
        <div class="game-copy">
          <span class="game-tag">ARCADE · SIDE BY SIDE</span>
          <strong>Flappy Duo</strong>
          <small>Tap to flap through gaps. Last bird flying wins.</small>
        </div>
        <span class="game-arrow">→</span>
      </button>
    `;
  },

  mount(container, api) {
    container.innerHTML = `
      <button class="back-button" id="flappy-back-btn">← All games</button>
      <div class="race-heading compact-heading">
        <div class="eyebrow">FLAPPY DUO</div>
        <h2>Keep flying.</h2>
        <p id="flappy-message" class="muted">Waiting for both players…</p>
      </div>

      <div class="flappy-arena">
        <div class="flappy-pane">
          <div class="pane-header">
            <span class="pane-player"><span class="player-dot red"></span><span id="flappy-a-name">Player A</span></span>
            <span id="flappy-a-score" class="pane-score">0 pts</span>
          </div>
          <canvas id="flappy-canvas-a" width="320" height="400"></canvas>
        </div>

        <div class="flappy-pane">
          <div class="pane-header">
            <span class="pane-player"><span class="player-dot blue"></span><span id="flappy-b-name">Player B</span></span>
            <span id="flappy-b-score" class="pane-score">0 pts</span>
          </div>
          <canvas id="flappy-canvas-b" width="320" height="400"></canvas>
        </div>
      </div>

      <div class="race-controls">
        <div class="race-status-row"><span id="flappy-status">Waiting for players</span><span id="flappy-role">YOUR BIRD</span></div>
        <button id="flap-button" class="action-button" disabled>WAITING…</button>
        <p class="race-hint">Tap to flap. Survive longer than your partner.</p>
      </div>
    `;

    const triggerFlap = () => {
      const { room, player } = api.getContext();
      if (!room || !player) return;
      if (room.flappy?.winner || !room.players?.A || !room.players?.B) return;
      api.sendAction("flap");
    };

    container.querySelector("#flappy-back-btn").addEventListener("click", () => {
      api.onBackToLobby();
    });

    container.querySelector("#flap-button").addEventListener("click", triggerFlap);

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" || e.code === "ArrowUp") {
        if (container.classList.contains("active") && !container.querySelector("#flap-button").disabled) {
          e.preventDefault();
          triggerFlap();
        }
      }
    });
  },

  onAction({ room, slot, actionType, broadcast }) {
    if (actionType !== "flap" || room?.game?.selected !== "flappy") return false;
    if (!room.players?.A || !room.players?.B) return false;

    const f = room.flappy;
    if (!f || f.winner) return false;

    const bird = f[slot];
    if (!bird || !bird.alive) return false;

    if (!f.started) {
      f.started = true;
      stopLoop();
      loopTimer = setInterval(() => stepPhysics(room, broadcast), 33);
    }
    bird.vy = FLAP_VELOCITY;
    return true;
  },

  render({ room, player }) {
    if (!room) return;
    const a = room.players?.A;
    const b = room.players?.B;
    const state = room.flappy || this.createInitialState();

    document.getElementById("flappy-a-name").textContent = a?.name || "Player A";
    document.getElementById("flappy-b-name").textContent = b?.name || "Player B";
    document.getElementById("flappy-a-score").textContent = `${state.A?.score || 0} pts`;
    document.getElementById("flappy-b-score").textContent = `${state.B?.score || 0} pts`;

    drawPane("flappy-canvas-a", "A", state);
    drawPane("flappy-canvas-b", "B", state);

    const bothReady = !!a && !!b;
    const finished = !!state.winner;
    const mineSlot = player?.slot || "A";
    const myAlive = !!state[mineSlot]?.alive;
    const mineColor = mineSlot === "A" ? "red" : "blue";

    document.getElementById("flappy-message").textContent = finished
      ? state.winner === "TIE"
        ? "Both crashed at the exact same moment — it's a tie!"
        : `${room.players[state.winner]?.name || "A player"} wins!`
      : bothReady
        ? state.started
          ? "Dodge the pipes — last bird flying wins!"
          : "Both players ready! Tap FLAP to start."
        : "Waiting for both players…";

    document.getElementById("flappy-status").textContent = finished
      ? "ROUND OVER"
      : !bothReady
        ? "WAITING FOR PLAYER"
        : !myAlive
          ? "WATCHING PARTNER"
          : state.started
            ? "IN FLIGHT"
            : "READY";

    document.getElementById("flappy-role").textContent = player
      ? `${player.name.toUpperCase()} · ${mineSlot === "A" ? "CORAL" : "SKY"} BIRD`
      : "YOUR BIRD";

    const flapBtn = document.getElementById("flap-button");
    flapBtn.classList.toggle("blue", mineColor === "blue");
    flapBtn.disabled = !bothReady || finished || !myAlive || !player;
    flapBtn.textContent = finished
      ? "ROUND OVER"
      : !bothReady
        ? "WAITING…"
        : !myAlive
          ? "CRASHED"
          : "FLAP!";
  },

  getOutcome(room) {
    const state = room?.flappy;
    if (!state?.winner) return null;
    return {
      winner: state.winner,
      subtitle: `${room.players?.A?.name || "Player A"}: ${state.A?.score || 0} pts · ${room.players?.B?.name || "Player B"}: ${state.B?.score || 0} pts`
    };
  },

  stop() {
    stopLoop();
  }
};
