const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = __dirname;
const port = Number(process.env.PORT || 4173);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const players = new Map();
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!file.startsWith(root + path.sep) && file !== path.join(root, 'index.html')) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (error, data) => {
    if (error) { res.writeHead(error.code === 'ENOENT' ? 404 : 500); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
function frame(text) {
  const body = Buffer.from(text);
  if (body.length < 126) return Buffer.concat([Buffer.from([0x81, body.length]), body]);
  const header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(body.length, 2);
  return Buffer.concat([header, body]);
}
function snapshot() {
  const list = [...players.values()].map(({ socket, buffer, ...p }) => p);
  for (const p of players.values()) if (!p.socket.destroyed) p.socket.write(frame(JSON.stringify({ type: 'players', selfId: p.id, players: list })));
}
server.on('upgrade', (req, socket) => {
  if (new URL(req.url, `http://${req.headers.host}`).pathname !== '/multiplayer') { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const id = crypto.randomUUID().slice(0, 8);
  const player = { id, name: `Explorer ${id.slice(-3)}`, x: 0, y: 0, z: 4, yaw: Math.PI, socket, buffer: Buffer.alloc(0) };
  players.set(id, player); snapshot();
  socket.on('data', chunk => {
    player.buffer = Buffer.concat([player.buffer, chunk]);
    while (player.buffer.length >= 2) {
      const b0 = player.buffer[0], b1 = player.buffer[1]; let length = b1 & 127, offset = 2;
      if (length === 126) { if (player.buffer.length < 4) return; length = player.buffer.readUInt16BE(2); offset = 4; }
      else if (length === 127) { if (player.buffer.length < 10) return; const big = player.buffer.readBigUInt64BE(2); if (big > 65536n) { socket.destroy(); return; } length = Number(big); offset = 10; }
      const masked = !!(b1 & 128); if (masked) offset += 4;
      if (player.buffer.length < offset + length) return;
      let payload = player.buffer.subarray(offset, offset + length);
      if (masked) { const mask = player.buffer.subarray(offset - 4, offset); payload = Buffer.from(payload); for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]; }
      player.buffer = player.buffer.subarray(offset + length);
      const opcode = b0 & 15;
      if (opcode === 8) { socket.end(); return; }
      if (opcode === 9) { socket.write(Buffer.from([0x8a, 0])); continue; }
      if (opcode !== 1) continue;
      try {
        const data = JSON.parse(payload.toString());
        if (data.type === 'join' && typeof data.name === 'string') player.name = data.name.slice(0, 20);
        if (data.type === 'move') {
          for (const key of ['x', 'y', 'z', 'yaw']) if (Number.isFinite(data[key])) player[key] = Math.max(-100, Math.min(100, data[key]));
        }
        snapshot();
      } catch { /* Ignore malformed client messages. */ }
    }
  });
  socket.on('close', () => { players.delete(id); snapshot(); });
  socket.on('error', () => { players.delete(id); });
});
server.listen(port, '0.0.0.0', () => console.log(`Portfolio multiplayer running at http://127.0.0.1:${port}`));


