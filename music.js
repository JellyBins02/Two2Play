// Music Room Module
// Flow:
// 1. Entry card sits above MINI-GAMES in the lounge.
// 2. Clicking it opens a SweetAlert2 Paid Account Setup popup (on first entry, or via the status pill):
//    - User ticks if they have YouTube Premium and/or Spotify Premium (or neither).
//    - If neither is ticked, clicking Continue navigates straight into the Music Room.
//    - If YouTube and/or Spotify is ticked, the user is redirected first to the login page(s)
//      for the ticked platform(s) and confirms they signed in before entering the Music Room.
// 3. Lowest-Common-Denominator Account Rule:
//    - Both players paid on selected platform => Account mode (ad-free).
//    - Either player unpaid on selected platform => Default mode (with ads/previews).

const LOGOUT_URLS = {
  youtube: "https://accounts.google.com/Logout",
  spotify: "https://accounts.spotify.com/logout"
};

const LOGIN_URLS = {
  youtube: "https://accounts.google.com/ServiceLogin?service=youtube",
  spotify: "https://accounts.spotify.com/login"
};

let lastRenderedEmbedKey = "";
let hasPromptedAccountSetup = false;

function parseYouTube(rawUrl) {
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = u.pathname.split("/").filter(Boolean)[0];
      return id ? { kind: "video", id } : null;
    }
    if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
      const list = u.searchParams.get("list");
      const v = u.searchParams.get("v");
      if (v) return { kind: "video", id: v };
      if (list) return { kind: "playlist", id: list };
      const parts = u.pathname.split("/").filter(Boolean);
      if ((parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") && parts[1]) {
        return { kind: "video", id: parts[1] };
      }
    }
  } catch {}
  return null;
}

function parseSpotify(rawUrl) {
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.replace(/^www\./, "");
    if (host !== "open.spotify.com") return null;
    const parts = u.pathname.split("/").filter(Boolean);
    const filtered = parts[0]?.startsWith("intl-") ? parts.slice(1) : parts;
    const kind = filtered[0];
    const id = filtered[1];
    if (["track", "album", "playlist", "episode"].includes(kind) && id) {
      return { kind, id };
    }
  } catch {}
  return null;
}

function formatTrackLabel(track) {
  if (!track) return "";
  const platformLabel = track.platform === "youtube" ? "YouTube" : "Spotify";
  const kindLabel = track.kind ? track.kind.charAt(0).toUpperCase() + track.kind.slice(1) : "Audio";
  return `${platformLabel} ${kindLabel} · ${track.id}`;
}

function buildEmbedUrl(track, usePaidAccount, isPaused) {
  if (!track) return "";
  if (track.platform === "youtube") {
    const domain = usePaidAccount ? "https://www.youtube.com" : "https://www.youtube-nocookie.com";
    const auto = isPaused ? "0" : "1";
    if (track.kind === "playlist") {
      return `${domain}/embed/videoseries?list=${encodeURIComponent(track.id)}&autoplay=${auto}&rel=0`;
    }
    return `${domain}/embed/${encodeURIComponent(track.id)}?autoplay=${auto}&rel=0`;
  }
  if (track.platform === "spotify") {
    return `https://open.spotify.com/embed/${encodeURIComponent(track.kind)}/${encodeURIComponent(track.id)}?utm_source=generator&theme=0`;
  }
  return "";
}

function canUsePaidForPlatform(room, platform) {
  const aPaid = !!room?.music?.accounts?.A?.[`${platform}Paid`];
  const bPaid = !!room?.music?.accounts?.B?.[`${platform}Paid`];
  return aPaid && bPaid;
}

async function promptPaidAccountFlow(api, forceOpen = false) {
  const { room, player } = api.getContext();
  if (!room || !player) {
    api.openMusicPage();
    return;
  }

  if (hasPromptedAccountSetup && !forceOpen) {
    api.openMusicPage();
    return;
  }

  const slot = player.slot || "A";
  const existing = room.music?.accounts?.[slot] || { youtubePaid: false, spotifyPaid: false };

  if (typeof Swal === "undefined") {
    hasPromptedAccountSetup = true;
    api.openMusicPage();
    return;
  }

  // Step 1: Ask which paid account(s) the user has (YouTube Premium, Spotify Premium, or neither)
  const step1 = await Swal.fire({
    title: "Your Music Account",
    html: `
      <p style="margin:0 0 12px;font-size:13px;color:#5c524b;line-height:1.45;">
        Check any paid subscription you have. If both of you have a paid plan on a platform, playback is ad-free; otherwise both get default playback with ads.
      </p>
      <div style="display:grid;gap:8px;text-align:left;margin:8px 0 4px;">
        <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:#f3eadf;border-radius:12px;font-size:13px;font-weight:700;color:#2d2622;cursor:pointer;">
          <input type="checkbox" id="swal-paid-yt" ${existing.youtubePaid ? "checked" : ""} style="width:17px;height:17px;margin:0;accent-color:#d96b52;">
          <span>I have YouTube Premium</span>
        </label>
        <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:#f3eadf;border-radius:12px;font-size:13px;font-weight:700;color:#2d2622;cursor:pointer;">
          <input type="checkbox" id="swal-paid-sp" ${existing.spotifyPaid ? "checked" : ""} style="width:17px;height:17px;margin:0;accent-color:#d96b52;">
          <span>I have Spotify Premium</span>
        </label>
      </div>
      <small style="display:block;margin-top:8px;font-size:11px;color:#7d736b;">
        Leave both unchecked if you have neither.
      </small>
    `,
    showCancelButton: true,
    confirmButtonText: "Continue →",
    cancelButtonText: "Cancel",
    background: "#fffaf3",
    color: "#2d2622",
    confirmButtonColor: "#d96b52",
    cancelButtonColor: "#7a8c82",
    preConfirm: () => {
      return {
        youtubePaid: !!document.getElementById("swal-paid-yt")?.checked,
        spotifyPaid: !!document.getElementById("swal-paid-sp")?.checked
      };
    }
  });

  if (!step1.isConfirmed || !step1.value) return;

  const { youtubePaid, spotifyPaid } = step1.value;
  api.sendAction("set-accounts", { youtubePaid, spotifyPaid });

  // Neither ticked => go straight into Music Room
  if (!youtubePaid && !spotifyPaid) {
    hasPromptedAccountSetup = true;
    api.openMusicPage();
    return;
  }

  // Step 2: Ticked platform(s) => redirect user to sign in on the ticked platform(s) BEFORE entering Music Room
  const tickedPlatforms = [];
  if (youtubePaid) {
    tickedPlatforms.push({ key: "youtube", name: "YouTube", url: LOGIN_URLS.youtube });
  }
  if (spotifyPaid) {
    tickedPlatforms.push({ key: "spotify", name: "Spotify", url: LOGIN_URLS.spotify });
  }

  // Open the first ticked platform's login page right away (triggered from user click)
  window.open(tickedPlatforms[0].url, "_blank", "noopener,noreferrer");

  const linksHtml = tickedPlatforms.map(p => `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;margin:6px 0;background:#f3eadf;border-radius:12px;font-size:13px;">
      <strong>${p.name} Account</strong>
      <a href="${p.url}" target="_blank" rel="noopener noreferrer" style="color:#bf5740;font-weight:800;text-decoration:underline;">Open ${p.name} Login ↗</a>
    </div>
  `).join("");

  const step2 = await Swal.fire({
    title: "Sign in to your account",
    html: `
      <p style="margin:0 0 10px;font-size:13px;color:#5c524b;line-height:1.45;">
        We opened the login page for your selected platform. Finish signing in there first, then enter the Music Room:
      </p>
      ${linksHtml}
      <label style="display:flex;align-items:center;justify-content:center;gap:8px;margin-top:12px;font-size:13px;font-weight:700;color:#2d2622;cursor:pointer;">
        <input type="checkbox" id="swal-login-done" style="width:16px;height:16px;margin:0;accent-color:#d96b52;">
        <span>I've signed in to my selected platform(s)</span>
      </label>
    `,
    showCancelButton: true,
    confirmButtonText: "Enter Music Room →",
    cancelButtonText: "Back",
    background: "#fffaf3",
    color: "#2d2622",
    confirmButtonColor: "#d96b52",
    cancelButtonColor: "#7a8c82",
    preConfirm: () => {
      const done = document.getElementById("swal-login-done")?.checked;
      if (!done) {
        Swal.showValidationMessage("Please sign in first and check the confirmation box.");
        return false;
      }
      return true;
    }
  });

  if (step2.isConfirmed) {
    hasPromptedAccountSetup = true;
    api.openMusicPage();
  }
}

export const musicRoom = {
  createInitialState() {
    return {
      selectedPlatform: "youtube",
      accounts: {
        A: { youtubePaid: false, spotifyPaid: false },
        B: { youtubePaid: false, spotifyPaid: false }
      },
      currentTrack: null,
      isPaused: false,
      queue: [],
      playNonce: 0
    };
  },

  mount({ entryContainer, pageContainer, api }) {
    // 1. Lounge entry card (above MINI-GAMES)
    entryContainer.innerHTML = `
      <button type="button" id="open-music-room" class="game-card music-entry-card">
        <div class="game-art music-art" aria-hidden="true">
          <span class="vinyl-disc"></span>
          <span class="vinyl-core"></span>
          <span class="note-badge">♪</span>
        </div>
        <div class="game-copy">
          <span class="game-tag">LOUNGE · SHARED QUEUE</span>
          <strong>Music Room</strong>
          <small id="music-entry-summary">Open to queue YouTube or Spotify audio together.</small>
        </div>
        <span class="game-arrow">→</span>
      </button>
    `;

    entryContainer.querySelector("#open-music-room").addEventListener("click", () => {
      promptPaidAccountFlow(api, false);
    });

    // 2. Dedicated Music Room page (#screen-music)
    pageContainer.innerHTML = `
      <button type="button" class="back-button" id="music-back-btn">← Back to lounge</button>

      <div class="music-page-header">
        <div>
          <div class="eyebrow">AUDIO-ONLY LOUNGE</div>
          <h2>Music Room</h2>
          <p class="muted">Queue songs together. Music keeps playing if you head back to pick a game.</p>
        </div>
        <button type="button" id="music-account-trigger" class="music-mode-pill" title="Update your paid account status">
          DEFAULT · WITH ADS
        </button>
      </div>

      <!-- Music Player & Play Controls -->
      <div class="music-player-card">
        <div class="now-playing-bar">
          <div id="music-eq-bars" class="eq-bars paused" aria-hidden="true"><span></span><span></span><span></span></div>
          <div class="now-playing-meta">
            <strong id="music-now-title">Nothing playing yet</strong>
            <small id="music-now-sub">Choose a platform and paste a link below to start.</small>
          </div>
        </div>

        <div id="music-embed-shell" class="music-embed-shell" hidden>
          <iframe
            id="music-iframe"
            title="Audio Player"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="lazy"
          ></iframe>
        </div>

        <div class="music-transport-controls">
          <button type="button" id="music-playpause-btn" class="transport-btn primary" disabled>▶ Play</button>
          <button type="button" id="music-next-btn" class="transport-btn" disabled>Next ⏭</button>
          <button type="button" id="music-stop-btn" class="transport-btn" disabled>⏹ Stop</button>
        </div>
      </div>

      <!-- Platform Selection, Link Input & Scrollable Queue -->
      <div class="music-card">
        <div class="music-status-strip">
          <p id="music-rule-note" class="music-rule-note">
            Both players must have a paid plan on a platform to play ad-free; otherwise both get default playback with ads.
          </p>
          <button type="button" id="music-change-account-btn" class="music-link-btn">Account status</button>
        </div>

        <div class="music-platform-row">
          <span class="tiny-label">PLATFORM &amp; LINK</span>
          <div class="platform-tabs" role="tablist">
            <button type="button" class="platform-tab active" data-platform="youtube">YouTube</button>
            <button type="button" class="platform-tab" data-platform="spotify">Spotify</button>
          </div>
        </div>

        <form id="music-link-form" class="music-form">
          <input
            id="music-url-input"
            type="url"
            autocomplete="off"
            placeholder="Paste a YouTube or YouTube Music link…"
            required
          >
          <button type="submit" class="button button-primary music-play-btn">Add to Queue</button>
        </form>

        <div class="music-queue-section">
          <div class="music-queue-header">
            <span class="tiny-label">UP NEXT QUEUE</span>
            <span id="music-queue-count" class="queue-count">0 songs</span>
          </div>
          <div id="music-queue-list" class="music-queue-list scrollable-queue">
            <p class="queue-empty">No songs queued yet. Paste a link above to add one.</p>
          </div>
        </div>
      </div>
    `;

    pageContainer.querySelector("#music-back-btn").addEventListener("click", () => {
      api.backToLobby();
    });

    pageContainer.querySelector("#music-account-trigger").addEventListener("click", () => {
      promptPaidAccountFlow(api, true);
    });

    pageContainer.querySelector("#music-change-account-btn").addEventListener("click", () => {
      promptPaidAccountFlow(api, true);
    });

    pageContainer.querySelectorAll("[data-platform]").forEach(btn => {
      btn.addEventListener("click", () => {
        api.sendAction("select-platform", { platform: btn.dataset.platform });
      });
    });

    pageContainer.querySelector("#music-link-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const { room } = api.getContext();
      const platform = room?.music?.selectedPlatform || "youtube";
      const input = pageContainer.querySelector("#music-url-input");
      const rawUrl = input.value.trim();
      if (!rawUrl) return;

      const parsed = platform === "youtube" ? parseYouTube(rawUrl) : parseSpotify(rawUrl);
      if (!parsed) {
        api.toast(
          platform === "youtube"
            ? "Paste a valid YouTube or YouTube Music link."
            : "Paste a valid open.spotify.com track, album, or playlist link."
        );
        return;
      }

      api.sendAction("enqueue-link", {
        platform,
        kind: parsed.kind,
        id: parsed.id
      });
      input.value = "";
    });

    pageContainer.querySelector("#music-playpause-btn").addEventListener("click", () => {
      api.sendAction("toggle-play");
    });

    pageContainer.querySelector("#music-next-btn").addEventListener("click", () => {
      api.sendAction("next-track");
    });

    pageContainer.querySelector("#music-stop-btn").addEventListener("click", () => {
      api.sendAction("stop-music");
    });

    pageContainer.querySelector("#music-queue-list").addEventListener("click", (e) => {
      const playNowBtn = e.target.closest("[data-play-index]");
      if (playNowBtn) {
        api.sendAction("play-queued", { index: Number(playNowBtn.dataset.playIndex) });
        return;
      }
      const removeBtn = e.target.closest("[data-remove-index]");
      if (removeBtn) {
        api.sendAction("remove-queued", { index: Number(removeBtn.dataset.removeIndex) });
      }
    });
  },

  onAction({ room, slot, actionType, data }) {
    if (!room) return false;
    if (!room.music) room.music = this.createInitialState();
    const m = room.music;
    if (!Array.isArray(m.queue)) m.queue = [];

    if (actionType === "set-accounts") {
      if (!m.accounts[slot]) {
        m.accounts[slot] = { youtubePaid: false, spotifyPaid: false };
      }
      m.accounts[slot].youtubePaid = !!data?.youtubePaid;
      m.accounts[slot].spotifyPaid = !!data?.spotifyPaid;
      return true;
    }

    if (actionType === "set-account") {
      const platform = data?.platform === "spotify" ? "spotify" : "youtube";
      if (!m.accounts[slot]) {
        m.accounts[slot] = { youtubePaid: false, spotifyPaid: false };
      }
      m.accounts[slot][`${platform}Paid`] = !!data?.paid;
      return true;
    }

    if (actionType === "select-platform") {
      const platform = data?.platform === "spotify" ? "spotify" : "youtube";
      m.selectedPlatform = platform;
      return true;
    }

    if (actionType === "enqueue-link") {
      const platform = data?.platform === "spotify" ? "spotify" : "youtube";
      const addedBy = room.players?.[slot]?.name || (slot === "A" ? "Player A" : "Player B");
      const entry = {
        uid: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        platform,
        kind: data.kind,
        id: data.id,
        addedBy,
        addedSlot: slot
      };
      m.selectedPlatform = platform;

      if (!m.currentTrack) {
        m.currentTrack = entry;
        m.isPaused = false;
        m.playNonce = Number(m.playNonce || 0) + 1;
      } else {
        m.queue.push(entry);
      }
      return true;
    }

    if (actionType === "toggle-play") {
      if (!m.currentTrack) {
        if (m.queue.length > 0) {
          m.currentTrack = m.queue.shift();
          m.isPaused = false;
          m.playNonce = Number(m.playNonce || 0) + 1;
          return true;
        }
        return false;
      }
      m.isPaused = !m.isPaused;
      m.playNonce = Number(m.playNonce || 0) + 1;
      return true;
    }

    if (actionType === "play-queued") {
      const idx = Number(data?.index);
      if (idx < 0 || idx >= m.queue.length) return false;
      const [picked] = m.queue.splice(idx, 1);
      if (m.currentTrack) {
        m.queue.unshift(m.currentTrack);
      }
      m.currentTrack = picked;
      m.isPaused = false;
      m.playNonce = Number(m.playNonce || 0) + 1;
      return true;
    }

    if (actionType === "remove-queued") {
      const idx = Number(data?.index);
      if (idx < 0 || idx >= m.queue.length) return false;
      m.queue.splice(idx, 1);
      return true;
    }

    if (actionType === "next-track") {
      if (m.queue.length > 0) {
        m.currentTrack = m.queue.shift();
        m.isPaused = false;
        m.playNonce = Number(m.playNonce || 0) + 1;
      } else {
        m.currentTrack = null;
        m.isPaused = false;
        m.playNonce = Number(m.playNonce || 0) + 1;
      }
      return true;
    }

    if (actionType === "stop-music") {
      m.currentTrack = null;
      m.isPaused = false;
      m.playNonce = Number(m.playNonce || 0) + 1;
      return true;
    }

    return false;
  },

  render({ room }) {
    if (!room) return;
    const m = room.music || this.createInitialState();
    const queue = Array.isArray(m.queue) ? m.queue : [];

    const entrySummary = document.getElementById("music-entry-summary");
    if (entrySummary) {
      if (m.currentTrack) {
        const stateWord = m.isPaused ? "Paused" : "Playing";
        entrySummary.textContent = `${stateWord}: ${formatTrackLabel(m.currentTrack)} · ${queue.length} in queue`;
      } else if (queue.length > 0) {
        entrySummary.textContent = `${queue.length} ${queue.length === 1 ? "song" : "songs"} waiting in the queue.`;
      } else {
        entrySummary.textContent = "Open to queue YouTube or Spotify audio together.";
      }
    }

    const platform = m.selectedPlatform || "youtube";
    document.querySelectorAll("[data-platform]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.platform === platform);
    });

    const input = document.getElementById("music-url-input");
    if (input) {
      input.placeholder = platform === "youtube"
        ? "Paste a YouTube or YouTube Music link…"
        : "Paste an open.spotify.com track, album, or playlist link…";
    }

    const activePlatform = m.currentTrack?.platform || platform;
    const usePaid = canUsePaidForPlatform(room, activePlatform);
    const pill = document.getElementById("music-account-trigger");
    if (pill) {
      pill.textContent = usePaid
        ? `${activePlatform.toUpperCase()} · AD-FREE`
        : `${activePlatform.toUpperCase()} · WITH ADS`;
      pill.classList.toggle("ad-free", usePaid);
    }

    const ruleNote = document.getElementById("music-rule-note");
    if (ruleNote) {
      const bothConnected = !!room.players?.A && !!room.players?.B;
      if (!bothConnected) {
        ruleNote.textContent = "Waiting for your partner to join so both account statuses can be checked.";
      } else if (usePaid) {
        ruleNote.textContent = `Both of you have paid ${activePlatform === "youtube" ? "YouTube" : "Spotify"} accounts—playing ad-free.`;
      } else {
        ruleNote.textContent = `At least one player has no paid ${activePlatform === "youtube" ? "YouTube" : "Spotify"} plan—playing default mode with ads.`;
      }
    }

    const embedShell = document.getElementById("music-embed-shell");
    const iframe = document.getElementById("music-iframe");
    const eqBars = document.getElementById("music-eq-bars");
    const playPauseBtn = document.getElementById("music-playpause-btn");
    const nextBtn = document.getElementById("music-next-btn");
    const stopBtn = document.getElementById("music-stop-btn");

    if (!m.currentTrack) {
      document.getElementById("music-now-title").textContent = "Nothing playing yet";
      document.getElementById("music-now-sub").textContent = "Choose a platform and paste a link below to start.";
      if (eqBars) eqBars.classList.add("paused");
      if (embedShell) embedShell.hidden = true;
      if (iframe && iframe.src) iframe.src = "";
      lastRenderedEmbedKey = "";

      if (playPauseBtn) {
        playPauseBtn.disabled = queue.length === 0;
        playPauseBtn.textContent = "▶ Play";
      }
      if (nextBtn) nextBtn.disabled = queue.length === 0;
      if (stopBtn) stopBtn.disabled = true;
    } else {
      const track = m.currentTrack;
      const trackUsePaid = canUsePaidForPlatform(room, track.platform);
      const isPaused = !!m.isPaused;

      document.getElementById("music-now-title").textContent = formatTrackLabel(track);
      document.getElementById("music-now-sub").textContent =
        `Added by ${track.addedBy || "Player"} · ${trackUsePaid ? "Account Mode (Ad-Free)" : "Default Mode (With Ads)"}${isPaused ? " · Paused" : ""}`;

      if (eqBars) eqBars.classList.toggle("paused", isPaused);

      if (playPauseBtn) {
        playPauseBtn.disabled = false;
        playPauseBtn.textContent = isPaused ? "▶ Resume" : "⏸ Pause";
      }
      if (nextBtn) nextBtn.disabled = queue.length === 0;
      if (stopBtn) stopBtn.disabled = false;

      if (embedShell) {
        embedShell.hidden = false;
        embedShell.classList.toggle("is-youtube", track.platform === "youtube");
        embedShell.classList.toggle("is-spotify", track.platform === "spotify");
      }

      const embedKey = `${m.playNonce}-${track.platform}-${track.kind}-${track.id}-${trackUsePaid ? "paid" : "free"}-${isPaused ? "paused" : "play"}`;
      if (embedKey !== lastRenderedEmbedKey && iframe) {
        lastRenderedEmbedKey = embedKey;
        iframe.src = buildEmbedUrl(track, trackUsePaid, isPaused);
      }
    }

    const countEl = document.getElementById("music-queue-count");
    const listEl = document.getElementById("music-queue-list");
    if (countEl) {
      countEl.textContent = `${queue.length} ${queue.length === 1 ? "song" : "songs"}`;
    }
    if (listEl) {
      if (queue.length === 0) {
        listEl.innerHTML = `<p class="queue-empty">No songs queued yet. Paste a link above to add one.</p>`;
      } else {
        listEl.innerHTML = queue.map((item, idx) => {
          const badgeClass = item.addedSlot === "B" ? "sky" : "coral";
          return `
            <div class="queue-item">
              <span class="queue-index">${idx + 1}</span>
              <div class="queue-info">
                <strong>${formatTrackLabel(item)}</strong>
                <span class="queue-by ${badgeClass}">Added by ${item.addedBy || "Player"}</span>
              </div>
              <div class="queue-actions">
                <button type="button" class="queue-mini-btn" data-play-index="${idx}" title="Play now">Play</button>
                <button type="button" class="queue-mini-btn muted-btn" data-remove-index="${idx}" title="Remove">✕</button>
              </div>
            </div>
          `;
        }).join("");
      }
    }
  },

  getLoggedInPlatforms(room, mySlot, isHost) {
    const accounts = room?.music?.accounts;
    if (!accounts) return [];
    const results = [];
    const slotsToCheck = isHost ? ["A", "B"] : [mySlot];

    slotsToCheck.forEach(slot => {
      const acc = accounts[slot];
      if (!acc) return;
      const ownerName = room.players?.[slot]?.name || (slot === "A" ? "Room Owner" : "Partner");
      const label = slot === mySlot ? `${ownerName} (You)` : ownerName;
      if (acc.youtubePaid) {
        results.push({ owner: label, platform: "YouTube", logoutUrl: LOGOUT_URLS.youtube });
      }
      if (acc.spotifyPaid) {
        results.push({ owner: label, platform: "Spotify", logoutUrl: LOGOUT_URLS.spotify });
      }
    });

    return results;
  },

  cleanup() {
    lastRenderedEmbedKey = "";
    hasPromptedAccountSetup = false;
    const iframe = document.getElementById("music-iframe");
    if (iframe) iframe.src = "";
  }
};
