const LOCAL_PLAYER_ID = "studio-local-player";

export function createLocalPlaytestRoom() {
  let closed = false;
  let physics = [];
  const player = {
    id: LOCAL_PLAYER_ID,
    username: "Studio Client",
    userId: "",
    model: "r6",
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    state: "idle",
    animation: "idle",
    animationTime: 0,
    grounded: true,
    moving: false,
    velocity: [0, 0, 0],
    health: 100,
    bodyColors: {},
    accessory: null,
    hair: null,
    faceAccessory: null,
    face: null,
    shirt: null,
    pants: null
  };

  const room = {
    onmessage: null,
    onreconnect: null,
    onclose: null,
    send(message) {
      if (closed || !message) return;

      if (message.type === "state") {
        if (Array.isArray(message.physics)) physics = message.physics;
        Object.assign(player, {
          model: message.model || player.model,
          x: Number(message.position?.[0]) || 0,
          y: Number(message.position?.[1]) || 0,
          z: Number(message.position?.[2]) || 0,
          yaw: Number(message.yaw) || 0,
          state: message.state || "idle",
          animation: message.animation || "idle",
          animationTime: Number(message.animationTime) || 0,
          grounded: Boolean(message.grounded),
          moving: Boolean(message.moving),
          velocity: Array.isArray(message.velocity) ? message.velocity.slice(0, 3) : [0, 0, 0],
          health: Number(message.health) || 100,
          bodyColors: message.bodyColors || {},
          accessory: message.accessory || null,
          hair: message.hair || null,
          faceAccessory: message.faceAccessory || null,
          face: message.face || null,
          shirt: message.shirt || null,
          pants: message.pants || null
        });
        queueMicrotask(() => {
          if (!closed) {
            room.onmessage?.({
              data: {
                type: "snapshot",
                timestamp: Date.now(),
                physicsOwnerId: LOCAL_PLAYER_ID,
                physics,
                players: [{ ...player }]
              }
            });
          }
        });
        return;
      }

      if (message.type === "chat") {
        queueMicrotask(() => {
          if (!closed) {
            room.onmessage?.({
              data: {
                type: "chat",
                from: LOCAL_PLAYER_ID,
                username: player.username,
                text: String(message.text || "").slice(0, 200),
                sentAt: Date.now()
              }
            });
          }
        });
      }
    },
    async close() {
      closed = true;
    }
  };

  window.setTimeout(() => {
    if (closed) return;
    room.onmessage?.({
      data: {
        type: "welcome",
        id: LOCAL_PLAYER_ID,
        physicsOwnerId: LOCAL_PLAYER_ID,
        physics,
        players: [{ ...player }]
      }
    });
  }, 0);

  return room;
}
