// Home Assistant WebSocket client for the PWA.
// Mirrors native-app/ha_client.py's approach (auth, subscribe, registries,
// service calls) but in vanilla JS for the browser/PWA runtime.
//
// Config-driven, not hardcoded: URL and token come from HAConfig
// (see config.js), never baked into this file.

class HAClient {
  constructor(url, token) {
    this.url = url; // e.g. "ws://homeassistant.local:8123/api/websocket"
    this.token = token;
    this.ws = null;
    this.msgId = 1;
    this.pending = new Map(); // id -> {resolve, reject}
    this.stateListeners = new Set();
    this.connected = false;
    this.connectionListeners = new Set();
    this._reconnectDelay = 1000;
    this._reconnectTimer = null;
    this._setupResumeListeners();
  }

  // Mobile browsers throttle/suspend timers and WebSockets while
  // backgrounded, so a phone reopened after sleep can sit on a stale
  // connection for up to the full backoff delay before the next retry
  // fires on its own. Force an immediate reconnect attempt as soon as
  // the tab is visible again or the network comes back, instead of
  // waiting on the timer.
  _setupResumeListeners() {
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") this._forceReconnectNow();
      });
    }
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => this._forceReconnectNow());
    }
  }

  _forceReconnectNow() {
    if (this.connected) return;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    this._reconnectDelay = 1000;
    this.connect().catch(() => {});
  }

  onStateChanged(fn) {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }

  onConnectionChange(fn) {
    this.connectionListeners.add(fn);
    return () => this.connectionListeners.delete(fn);
  }

  _setConnected(isConnected) {
    this.connected = isConnected;
    for (const fn of this.connectionListeners) fn(isConnected);
  }

  connect() {
    // Re-entrancy guard — found 2026-08-19: _forceReconnectNow() (fired on
    // visibilitychange/online, both routine for a tablet that sleeps/wakes)
    // could call connect() while a previous attempt from _scheduleReconnect()
    // was still CONNECTING. Each call built a brand-new WebSocket without
    // tearing down the old one, so two live sockets ended up both feeding
    // the shared stateListeners (every real event processed twice) and both
    // racing to call _setConnected()/_scheduleReconnect() on close. A single
    // in-flight promise means a second call just waits on the first instead
    // of opening a second socket.
    if (this._connectPromise) return this._connectPromise;

    if (this.authRejected) return Promise.reject(new Error("HA token rejected"));
    this._connectPromise = new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      // No auth_ok within 15 s (tunnel stall): close it so onclose settles this attempt
      // and schedules a retry, instead of leaving every later connect() waiting forever.
      const handshake = setTimeout(() => { if (ws === this.ws && !this.connected) try { ws.close(); } catch {} }, 15000);

      ws.onopen = () => {
        // wait for auth_required before sending auth
      };

      ws.onerror = (err) => {
        if (ws !== this.ws) return; // stale socket superseded after a fresh connect()
        if (!this.connected) reject(err);
      };

      ws.onclose = () => {
        if (ws !== this.ws) return; // stale socket superseded after a fresh connect()
        clearInterval(this._pingTimer);
        // Closed before auth_ok (HA restarting): settle this attempt so the
        // next connect() opens a new socket instead of waiting on it forever.
        if (!this.connected) reject(new Error("HA connection closed before auth"));
        this._setConnected(false);
        this._rejectAllPending(new Error("HA connection closed"));
        this._scheduleReconnect();
      };

      ws.onmessage = (event) => {
        if (ws !== this.ws) return; // stale socket superseded after a fresh connect()
        const msg = JSON.parse(event.data);

        if (msg.type === "auth_required") {
          ws.send(JSON.stringify({ type: "auth", access_token: this.token }));
          return;
        }

        if (msg.type === "auth_ok") {
          clearTimeout(handshake);
          this._setConnected(true);
          this._reconnectDelay = 1000;
          this._subscribeStateChanged();
          // Heartbeat (2026-11-23): after a Wi-Fi roam the socket can stay
          // half-open with no close event, showing frozen states for hours.
          // No pong within 10 s means the socket is dead: close it and reconnect.
          clearInterval(this._pingTimer);
          this._pingTimer = setInterval(() => {
            if (ws !== this.ws || !this.connected) return;
            this._send({ type: "ping" }).catch(() => {
              if (ws !== this.ws) return;
              // Don't wait for a close handshake a dead socket may never finish:
              // drop it now (its late onclose is ignored as stale) and reconnect.
              clearInterval(this._pingTimer);
              this.ws = null;
              try { ws.close(); } catch {}
              this._setConnected(false);
              this._rejectAllPending(new Error("HA connection lost"));
              this._scheduleReconnect();
            });
          }, 30000);
          resolve();
          return;
        }

        if (msg.type === "auth_invalid") {
          // A rotated or revoked token: retrying every 30 s forever only piles up
          // failed logins in HA (and risks an IP ban). Stop until the page reloads.
          clearTimeout(handshake);
          this.authRejected = true;
          this._setConnected(false);
          reject(new Error("HA auth failed: " + msg.message));
          return;
        }

        if (msg.type === "event" && msg.event?.event_type === "state_changed") {
          const { entity_id, new_state } = msg.event.data;
          for (const fn of this.stateListeners) fn(entity_id, new_state);
          return;
        }

        if (msg.type === "pong" && this.pending.has(msg.id)) {
          const { resolve: res } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          res();
          return;
        }

        if (msg.type === "result" && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.success) res(msg.result);
          else rej(new Error(msg.error?.message || "HA command failed"));
          return;
        }
      };
    }).finally(() => {
      this._connectPromise = null;
    });

    return this._connectPromise;
  }

  _scheduleReconnect() {
    if (this.authRejected) return;
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this.connect().catch(() => {});
    }, this._reconnectDelay);
    this._reconnectDelay = Math.min(this._reconnectDelay * 2, 30000);
  }

  // Bug found 2026-09-21 (Foyer bug sweep): nothing rejected entries left in
  // `pending` when the socket dropped mid-request, so a request in flight at
  // disconnect time never settled. Promise.allSettled() callers (the health
  // check) then hung forever waiting on that one never-resolving promise,
  // freezing health reporting silently. onclose now rejects everything
  // in-flight, and this also carries its own timeout so a half-open socket
  // that never fires onclose/onerror can't cause the same hang.
  _send(payload, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const id = this.msgId++;
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error("HA request timed out"));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({ id, ...payload }));
    });
  }

  _rejectAllPending(err) {
    for (const { reject } of this.pending.values()) reject(err);
    this.pending.clear();
  }

  _subscribeStateChanged() {
    this._send({ type: "subscribe_events", event_type: "state_changed" }).catch(() => {});
  }

  async getStates() {
    return this._send({ type: "get_states" });
  }

  async getAreaRegistry() {
    return this._send({ type: "config/area_registry/list" });
  }

  async getEntityRegistry() {
    return this._send({ type: "config/entity_registry/list" });
  }

  // Undocumented on purpose — HA's own frontend energy dashboard uses this
  // exact WS command, but the project explicitly doesn't document it since
  // it's subject to change without notice (see home-assistant/core#56052).
  // Used here for real day-by-day energy totals (Solar/Grid/Battery),
  // which get_states/get_history can't give — those only cover recent
  // short-term state changes, not the long-term recorder statistics this
  // needs. types: ["change"] returns how much accumulated *during* each
  // period directly, rather than needing to diff cumulative sums by hand.
  async getStatistics(entityIds, startTime, endTime, period = "day") {
    return this._send({
      type: "recorder/statistics_during_period",
      start_time: startTime,
      end_time: endTime,
      statistic_ids: entityIds,
      period,
      types: ["change"],
    });
  }

  // Raw state history since startTime (used by Security's "Today" tile).
  async getHistory(entityIds, startTime) {
    return this._send({
      type: "history/history_during_period",
      start_time: startTime,
      entity_ids: entityIds,
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    });
  }

  async getDeviceRegistry() {
    return this._send({ type: "config/device_registry/list" });
  }

  // WS, not REST (tried REST first — /api/error_log fails with a CORS
  // error from the browser since HA doesn't send Access-Control-Allow-Origin
  // for arbitrary origins; confirmed via live testing 2026-08-07). This WS
  // command returns already-structured entries (level/message/count/name),
  // no raw-text log parsing needed.
  async getSystemLog() {
    return this._send({ type: "system_log/list" });
  }

  async callService(domain, service, entityId, serviceData = {}) {
    return this._send({
      type: "call_service",
      domain,
      service,
      target: { entity_id: entityId },
      service_data: serviceData,
    });
  }
}
