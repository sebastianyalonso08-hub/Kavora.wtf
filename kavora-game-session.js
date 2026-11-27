(() => {
  class KavoraGameRoom {
    constructor(gameId) {
      this.gameId = gameId || 'main';
      this.socket = null;
      this._onmessage = null;
      this.pendingMessages = [];
      this.onclose = null;
      this.onreconnect = null;
      this.closedByUser = false;
      this.retries = 0;
      this.replaced = false;
      this.hasConnected = false;
      Object.defineProperty(this, 'onmessage', {
        get: () => this._onmessage,
        set: callback => {
          this._onmessage = typeof callback === 'function' ? callback : null;
          if (this._onmessage && this.pendingMessages.length) {
            const pending = this.pendingMessages.splice(0);
            queueMicrotask(() => pending.forEach(event => this._onmessage?.(event)));
          }
        }
      });
    }

    deliver(event) {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message?.type === 'replaced') {
        this.replaced = true;
        this.closedByUser = true;
      }
      if (this._onmessage) this._onmessage(event);
      else this.pendingMessages.push(event);
    }

    async connect() {
      const token = window.kavora?.getToken?.();
      if (!token) throw new Error('Sign in to join a KAVORA game.');
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${location.host}/multiplayer?token=${encodeURIComponent(token)}`);
      this.socket = ws;
      await new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => finish(new Error('Game connection timed out.')), 12000);
        const finish = error => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) reject(error); else resolve();
        };
        ws.addEventListener('open', () => {
          ws.send(JSON.stringify({ type: 'join', gameId: this.gameId }));
        }, { once: true });
        ws.addEventListener('message', event => {
          this.deliver(event);
          let message;
          try { message = JSON.parse(event.data); } catch { return; }
          if (message?.type === 'welcome' && message.gameId === this.gameId) finish();
          if (message?.type === 'error') finish(new Error(message.reason || 'Could not join this game.'));
        });
        ws.addEventListener('error', () => {
          finish(new Error('Could not connect to KAVORA game server.'));
          if (ws.readyState < WebSocket.CLOSING) ws.close();
        }, { once: true });
        ws.addEventListener('close', event => {
          finish(new Error(event.reason || 'Game connection closed before joining.'));
          this.handleClose(event, ws);
        });
      });
      this.hasConnected = true;
      ws.addEventListener('error', () => {});
      this.retries = 0;
      return this;
    }

    send(message) {
      if (!message || !this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
      try { this.socket.send(JSON.stringify(message)); return true; }
      catch { return false; }
    }

    async handleClose(event, closedSocket) {
      if (this.socket !== closedSocket) return;
      if (this.closedByUser || this.replaced || !this.hasConnected || this.retries >= 4) {
        this.onclose?.(event);
        return;
      }
      this.retries += 1;
      await new Promise(resolve => setTimeout(resolve, Math.min(500 * (2 ** (this.retries - 1)), 4000)));
      if (this.closedByUser || this.replaced) return;
      try {
        await this.connect();
        this.onreconnect?.();
      } catch (error) {
        const failedSocket = this.socket;
        if (failedSocket && failedSocket.readyState < WebSocket.CLOSING) failedSocket.close();
        if (this.retries >= 4) this.onclose?.({ reason: error.message });
      }
    }

    async close() {
      this.closedByUser = true;
      const ws = this.socket;
      if (ws && ws.readyState < WebSocket.CLOSING) ws.close(1000, 'Leaving game');
    }
  }

  window.KavoraSocket = {
    async joinRoom(gameId = window.__publishedGame?.id || 'main') {
      return new KavoraGameRoom(gameId).connect();
    }
  };
})();
