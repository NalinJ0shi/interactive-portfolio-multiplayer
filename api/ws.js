const http = require('node:http');
const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');

const server = http.createServer((req, res) => {
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});
const wss = new WebSocketServer({ server });
const players = new Map();

function sendRoster() {
  const list = [...players.values()].map(({ socket, ...player }) => player);
  for (const player of players.values()) {
    if (player.socket.readyState === player.socket.OPEN) {
      player.socket.send(JSON.stringify({ type: 'players', selfId: player.id, players: list }));
    }
  }
}

wss.on('connection', socket => {
  const id = crypto.randomUUID().slice(0, 8);
  const player = { id, name: 'Driver ' + id.slice(-3), x: 0, y: 0, z: 4, yaw: Math.PI, socket };
  players.set(id, player);
  sendRoster();
  socket.on('message', raw => {
    try {
      const message = JSON.parse(raw.toString());
      if (message.type === 'join' && typeof message.name === 'string') player.name = message.name.slice(0, 20);
      if (message.type === 'move') {
        for (const key of ['x', 'y', 'z', 'yaw']) {
          if (Number.isFinite(message[key])) player[key] = Math.max(-100, Math.min(100, message[key]));
        }
      }
      sendRoster();
    } catch {}
  });
  socket.on('close', () => { players.delete(id); sendRoster(); });
});

module.exports = (req, res) => server.emit('request', req, res);
