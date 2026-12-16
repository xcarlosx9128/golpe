import http from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { act, newHand, view } from './public/game.js';

const rooms = new Map();
const token = () => randomBytes(24).toString('hex');
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function invitation(req, code) {
  const origin = new URL('http://' + req.headers.host);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)) return null;
  const lan = Object.values(networkInterfaces()).flat().find(ip => ip.family === 'IPv4' && !ip.internal &&
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip.address));
  if (!lan) return null;
  origin.hostname = lan.address;
  origin.searchParams.set('sala',code);
  return origin.href;
}
const assets = new Map(Object.entries({
  '/carlos.jpeg':['carlos.jpeg','image/jpeg'], '/natie.jpeg':['natie.jpeg','image/jpeg'],
  '/': ['index.html','text/html'], '/style.css':['style.css','text/css'],
  '/app.js':['app.js','text/javascript'], '/game.js':['game.js','text/javascript'],
  '/relay.js':['relay.js','text/javascript'], '/relay-crypto.js':['relay-crypto.js','text/javascript'],
  '/online.js':['online.js','text/javascript'], '/peerjs.min.js':['peerjs.min.js','text/javascript'], '/icon.svg':['icon.svg','image/svg+xml']
}));
function send(res, status, data) {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}
async function body(req) {
  let raw = '';
  for await (const part of req) {
    raw += part;
    if (raw.length > 2048) throw Error('Solicitud demasiado larga.');
  }
  return JSON.parse(raw || '{}');
}
const server = http.createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    const asset = assets.get(path);
    if (req.method === 'GET' && asset) {
      const data = await readFile(new URL('./public/' + asset[0], import.meta.url));
      res.writeHead(200, {'Content-Type': asset[1] + '; charset=utf-8', 'Cache-Control':'no-cache'});
      return res.end(data);
    }
    if (path === '/api/rooms' && req.method === 'POST') {
      const {seat = 0} = await body(req);
      if (![0,1].includes(seat)) throw Error('Elige un perfil.');
      let code;
      do { code = Array.from({length: 6}, () => alphabet[randomInt(alphabet.length)]).join(''); } while (rooms.has(code));
      const key = token();
      rooms.set(code, {keys:seat === 0 ? [key,null] : [null,key], game:null, changed:Date.now(), rev:0});
      return send(res, 201, {code, key, seat, invite: invitation(req,code)});
    }
    const match = path.match(/^\/api\/rooms\/([A-Z2-9]{6})(?:\/(join|move|next))?$/);
    const room = match && rooms.get(match[1]);
    if (!room) return send(res, 404, {error:'No se encontró la sala.'});
    if (match[2] === 'join' && req.method === 'POST') {
      const {seat = room.keys.indexOf(null)} = await body(req);
      if (room.keys.every(Boolean)) return send(res, 409, {error:'Esta mesa ya tiene dos jugadores.'});
      const key = token();
      if (![0,1].includes(seat) || room.keys[seat]) throw Error('Ese perfil ya está en la mesa. Elige el otro perfil.');
      room.keys[seat] = key;
      room.game = newHand();
      room.rev++;
      room.changed = Date.now();
      return send(res, 200, {code: match[1], key, seat, invite: invitation(req,match[1])});
    }
    const p = room.keys.indexOf(req.headers.authorization?.replace(/^Bearer /, ''));
    if (p < 0) return send(res, 403, {error:'La sesión no pertenece a esta mesa.'});
    room.changed = Date.now();
    if (req.method === 'POST' && ['move','next'].includes(match[2])) {
      const data = await body(req);
      if (!room.game || data.rev !== room.rev) return send(res, 409, {error:'La mesa cambió. Revisa tu mano.'});
      if (match[2] === 'next') {
        if (!room.game.result) throw Error('La mano sigue en juego.');
        room.game = newHand(room.game);
      } else act(room.game, p, data.action, data.id, data.pair);
      room.rev++;
    } else if (req.method !== 'GET' || match[2]) return send(res, 405, {error:'Operación no disponible.'});
    return send(res, 200, {rev:room.rev, state:room.game ? view(room.game,p) : null});
  } catch (err) { send(res, 400, {error:err.message}); }
});
setInterval(() => {
  for (const [code,room] of rooms) if (Date.now()-room.changed > 24*3600000) rooms.delete(code);
}, 3600000).unref();
const port = Number(process.env.PORT || 4173);
server.listen(port, '0.0.0.0', () => console.log('Golpe: http://localhost:' + port));
