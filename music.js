// Music Room Module (Audio-Only Shared Listening with Queue & Attribution)
// Lowest-Common-Denominator Account Rule:
// - If BOTH players confirm a paid account on the selected platform (YouTube or Spotify),
//   the player loads with account cookies enabled (ad-free).
// - If EITHER player lacks a paid account on that platform, BOTH devices run in Default /
//   No-Account mode (youtube-nocookie / standard unauthenticated embed with ads/previews).

const LOGOUT_URLS = {
  youtube: "https://accounts.google.com/Logout",
  spotify: "https://accounts.spotify.com/logout"
};

const LOGIN_URLS = {
  youtube: "https://accounts.google.com/ServiceLogin?service=youtube",
  spotify: "https://accounts.spotify.com/login"
};

let lastRenderedEmbedKey = "";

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

function buildEmbedUrl(track, usePaidAccount) {
  if (!track) return "";
  if (track.platform === "youtube") {
    const domain = usePaidAccount ? "https://www.youtube.com" : "https://www.youtube-nocookie.com";
    if (track.kind === "playlist") {
      return `${domain}/embed/videoseries?list=${encodeURIComponent(track.id)}&autoplay=1&rel=0`;
    }
    return `${domain}/embed/${encodeURIComponent(track.id)}?autoplay=1&rel=0`;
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

export const musicRoom = {
  createInitialState() {
    return {
      selectedPlatform: "youtube",
      accounts: {
        A: { youtubePaid: false, spotifyPaid: false },
        B: { youtubePaid: false, spotifyPaid: false }
      },
      currentTrack: null,
      queue: [],
      playNonce: 0
    };
  },

  mount(container, api) {
    container.innerHTML = `
      <div class="music-card">
        <div class="music-header">
          <div>
            <strong class="music-title">Music Room</strong>
            <small class="music-sub">Audio-only shared listening while you hang out or play.</small>
          </div>
          <span id="music-mode-pill" class="music-mode-pill">DEFAULT · WITH ADS</span>
        </div>

        <div class="music-account-box">
          <div class="music-account-top">
            <span class="tiny-label">1. YOUR PAID ACCOUNT STATUS</span>
            <a id="music-signin-link" class="music-link" href="https://accounts.google.com/ServiceLogin?service=youtube" target="_blank" rel="noopener noreferrer">Sign in ↗</a>
          </div>
          <div class="music-checks">
            <label class="music-check">
              <input type="checkbox" id="chk-paid-youtube">
              <span>I have YouTube Premium</span>
            </label>
            <label class="music-check">
              <input type="checkbox" id="chk-paid-spotify">
              <span>I have Spotify Premium</span>
            </label>
          </div>
          <p id="music-rule-note" class="music-rule-note">
            Both players must have a paid plan on a platform to play ad-free; otherwise both get default playback with ads.
          </p>
        </div>

        <div class="music-platform-row">
          <span class="tiny-label">2. CHOOSE PLATFORM &amp; ADD TO QUEUE</span>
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
          <button type="submit" class="button button-primary music-play-btn">Add / Play</button>
        </form>

        <div id="music-player-area" class="music-player-area" hidden>
          <div class="now-playing-bar">
            <div class="eq-bars" aria-hidden="true"><span></span><span></span><span></span></div>
            <div class="now-playing-meta">
              <strong id="music-now-title">Now Playing</strong>
              <small id="music-now-sub">Added by Player</small>
            </div>
            <div class="music-player-actions">
              <button type="button" id="music-next-btn" class="text-button" hidden>Next →</button>
              <button type="button" id="music-stop-btn" class="text-button">Stop</button>
            </div>
          </div>

          <div id="music-embed-shell" class="music-embed-shell">
            <iframe
              id="music-iframe"
              title="Audio Player"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              loading="lazy"
            ></iframe>
          </div>
        </div>

        <div class="music-queue-section">
          <div class="music-queue-header">
            <span class="tiny-label">UP NEXT QUEUE</span>
            <span id="music-queue-count" class="queue-count">0 songs</span>
          </div>
          <div id="music-queue-list" class="music-queue-list">
            <p class="queue-empty">No songs queued yet. Paste a link above to add one.</p>
          </div>
        </div>
      </div>
    `;

    const ytCheck = container.querySelector("#chk-paid-youtube");
    const spCheck = container.querySelector("#chk-paid-spotify");

    ytCheck.addEventListener("change", () => {
      api.sendAction("set-account", { platform: "youtube", paid: ytCheck.checked });
    });

    spCheck.addEventListener("change", () => {
      api.sendAction("set-account", { platform: "spotify", paid: spCheck.checked });
    });

    container.querySelectorAll("[data-platform]").forEach(btn => {
      btn.addEventListener("click", () => {
        api.sendAction("select-platform", { platform: btn.dataset.platform });
      });
    });

    container.querySelector("#music-link-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const { room } = api.getContext();
      const platform = room?.music?.selectedPlatform || "youtube";
      const input = container.querySelector("#music-url-input");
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

    container.querySelector("#music-next-btn").addEventListener("click", () => {
      api.sendAction("next-track");
    });

    container.querySelector("#music-stop-btn").addEventListener("click", () => {
      api.sendAction("stop-music");
    });

    container.querySelector("#music-queue-list").addEventListener("click", (e) => {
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
        m.playNonce = Number(m.playNonce || 0) + 1;
      } else {
        m.queue.push(entry);
      }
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
        m.playNonce = Number(m.playNonce || 0) + 1;
      } else {
        m.currentTrack = null;
        m.playNonce = Number(m.playNonce || 0) + 1;
      }
      return true;
    }

    if (actionType === "stop-music") {
      m.currentTrack = null;
      m.playNonce = Number(m.playNonce || 0) + 1;
      return true;
    }

    return false;
  },

  render({ room, player }) {
    if (!room) return;
    const m = room.music || this.createInitialState();
    const queue = Array.isArray(m.queue) ? m.queue : [];
    const mineSlot = player?.slot || "A";
    const myAcc = m.accounts?.[mineSlot] || { youtubePaid: false, spotifyPaid: false };

    const ytCheck = document.getElementById("chk-paid-youtube");
    const spCheck = document.getElementById("chk-paid-spotify");
    if (ytCheck) ytCheck.checked = !!myAcc.youtubePaid;
    if (spCheck) spCheck.checked = !!myAcc.spotifyPaid;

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

    const signInLink = document.getElementById("music-signin-link");
    if (signInLink) {
      signInLink.href = LOGIN_URLS[platform];
      signInLink.textContent = platform === "youtube" ? "Sign in to YouTube ↗" : "Sign in to Spotify ↗";
    }

    const activePlatform = m.currentTrack?.platform || platform;
    const usePaid = canUsePaidForPlatform(room, activePlatform);
    const pill = document.getElementById("music-mode-pill");
    if (pill) {
      pill.textContent = usePaid
        ? `${activePlatform.toUpperCase()} · AD-FREE (BOTH PAID)`
        : `${activePlatform.toUpperCase()} · DEFAULT (WITH ADS)`;
      pill.classList.toggle("ad-free", usePaid);
    }

    const ruleNote = document.getElementById("music-rule-note");
    if (ruleNote) {
      const bothConnected = !!room.players?.A && !!room.players?.B;
      if (!bothConnected) {
        ruleNote.textContent = "Waiting for your partner to join so both account statuses can be checked.";
      } else if (usePaid) {
        ruleNote.textContent = `Both of you have paid ${activePlatform === "youtube" ? "YouTube" : "Spotify"} accounts—playing with your accounts (ad-free).`;
      } else {
        ruleNote.textContent = `At least one player has no paid ${activePlatform === "youtube" ? "YouTube" : "Spotify"} plan—both will hear default playback with ads.`;
      }
    }

    const playerArea = document.getElementById("music-player-area");
    const embedShell = document.getElementById("music-embed-shell");
    const iframe = document.getElementById("music-iframe");
    const nextBtn = document.getElementById("music-next-btn");

    if (!m.currentTrack) {
      if (playerArea) playerArea.hidden = true;
      if (iframe && iframe.src) iframe.src = "";
      lastRenderedEmbedKey = "";
    } else {
      if (playerArea) playerArea.hidden = false;
      const track = m.currentTrack;
      const trackUsePaid = canUsePaidForPlatform(room, track.platform);

      document.getElementById("music-now-title").textContent = formatTrackLabel(track);
      document.getElementById("music-now-sub").textContent =
        `Added by ${track.addedBy || "Player"} · ${trackUsePaid ? "Account Mode (Ad-Free)" : "Default Mode (With Ads)"}`;

      if (nextBtn) {
        nextBtn.hidden = queue.length === 0;
      }

      embedShell.classList.toggle("is-youtube", track.platform === "youtube");
      embedShell.classList.toggle("is-spotify", track.platform === "spotify");

      const embedKey = `${m.playNonce}-${track.platform}-${track.kind}-${track.id}-${trackUsePaid ? "paid" : "free"}`;
      if (embedKey !== lastRenderedEmbedKey) {
        lastRenderedEmbedKey = embedKey;
        iframe.src = buildEmbedUrl(track, trackUsePaid);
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
    const iframe = document.getElementById("music-iframe");
    if (iframe) iframe.src = "";
  }
};
