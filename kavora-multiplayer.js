(() => {
  class KavoraRoom {
    constructor() {
      this.socket = null;
      this.onmessage = null;
      this.onclose = null;
      this.onreconnect = null;
      this.closedByUser = false;
      this.retries = 0;
      this.connecting = null;
    }
    async connect() {
      const token = window.kavora?.getToken?.();
      if (!token) throw new Error("Sign in to join multiplayer.");
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${protocol}//${location.host}/multiplayer?token=${encodeURIComponent(token)}`;
      const ws = new WebSocket(url);
      this.socket = ws;
      await new Promise((resolve, reject) => {
        let opened = false;
        const timer = setTimeout(() => reject(new Error("Multiplayer connection timed out.")), 12000);
        ws.addEventListener("open", () => { opened = true; }, { once: true });
        ws.addEventListener("message", event => {
          let message;
          try { message = JSON.parse(event.data); } catch { return; }
          // The server's initial welcome means account verification and avatar hydration
          // have completed; only then may the game send its first spawn/state packet.
          if (message.type === "welcome" && (message.gameId == null || message.gameId === "")) {
            clearTimeout(timer);
            resolve();
          }
        });
        ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Could not connect to KAVORA multiplayer.")); }, { once: true });
        ws.addEventListener("close", event => {
          clearTimeout(timer);
          if (opened) reject(new Error(event.reason || "Multiplayer connection closed."));
          else reject(new Error("Multiplayer connection closed before opening."));
        }, { once: true });
      });
      ws.addEventListener("message", event => this.onmessage?.(event));
      ws.addEventListener("close", event => this.handleClose(event));
      ws.addEventListener("error", () => {});
      this.retries = 0;
      return this;
    }
    send(message) {
      if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
      this.socket.send(JSON.stringify(message));
    }
    async handleClose(event) {
      if (this.closedByUser) {
        this.onclose?.(event);
        return;
      }
      if (this.retries >= 4) {
        this.onclose?.(event);
        return;
      }
      this.retries++;
      await new Promise(resolve => setTimeout(resolve, Math.min(1000 * this.retries, 4000)));
      if (this.closedByUser) return;
      try {
        await this.connect();
        this.onreconnect?.();
      } catch {
        if (this.retries >= 4) this.onclose?.(event);
        else this.handleClose(event);
      }
    }
    async close() {
      this.closedByUser = true;
      if (this.socket && this.socket.readyState < WebSocket.CLOSING) this.socket.close(1000, "Leaving game");
    }
  }

  window.KavoraSocket = {
    async joinRoom() {
      const room = new KavoraRoom();
      return room.connect();
    }
  };
})();
