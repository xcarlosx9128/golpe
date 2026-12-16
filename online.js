import {newHand, act, view} from './game.js';

let peer, conn, game, host = false, revision = 0, latest, pending;
let mySeat;
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const prefix = 'golpe-xcarlosx9128-';
const delayError = 'No se pudo conectar a la sala. Comprueba el código y que ambas pestañas sigan abiertas.';

export function disconnect() {
  const old = peer;
  peer = null;
  conn = null;
  old?.destroy();
  if (pending) pending.reject(Error(delayError));
  pending = null;
}
function snapshot(player) {
  return {rev:revision,state:game ? view(game,player) : null};
}
function perform(player,path,data) {
  if (!game || data.rev !== revision) throw Error('La mesa cambió. Revisa tu mano.');
  if (path === '/next' && game.result) game = newHand(game);
  else if (path === '/move') act(game,player,data.action,data.id,data.pair);
  else throw Error('Jugada no disponible.');
  revision++;
  const remote = snapshot(1-mySeat);
  conn.send(remote);
  latest = snapshot(mySeat);
}
export async function openRoom(code, seat) {
  disconnect();
  if (![0,1].includes(seat)) throw Error('Elige un perfil.');
  mySeat = seat;
  host = !code;
  code ||= Array.from(crypto.getRandomValues(new Uint8Array(6)), n=>alphabet[n%32]).join('');
  if (!/^[A-Z2-9]{6}$/.test(code)) throw Error('Código inválido.');
  game = null; revision = 0; latest = {rev:0,state:null};
  const instance = new window.Peer(host ? prefix+code : undefined);
  peer = instance;
  await new Promise((resolve,reject) => {
    const timeout = setTimeout(()=>fail(),25000);
    function fail(message) { clearTimeout(timeout); reject(Error(typeof message === "string" ? message : delayError)); }
    function ready() { clearTimeout(timeout); resolve(); }
    function wire(channel) {
      if (host && (conn || channel.metadata?.seat !== 1-mySeat)) {
        channel.on('open',()=>channel.send({denied:conn ? 'La mesa ya está completa.' : 'Ese perfil ya está en la mesa. Elige el otro perfil.'}));
        return;
      }
      conn = channel;
      channel.on('close',()=>{if (peer === instance) { conn = null; if (game || !host) disconnect(); } fail();});
      channel.on('error',fail);
      channel.on('data',msg=>{
        if (peer !== instance || !msg || typeof msg !== 'object') return;
        if (host) {
          try { perform(1-mySeat,msg.path,msg.data); } catch (err) { channel.send({error:err.message}); }
        } else {
          // Only game data and plain text may enter the local renderer.
          if (/[<>&]/.test(JSON.stringify(msg))) return;
          if (msg.denied) { fail(msg.denied); return; }
          if (msg.error) pending?.reject(Error(msg.error));
          else if (Number.isInteger(msg.rev) && msg.state) { latest = msg; pending?.resolve(latest); ready(); }
          pending = null;
        }
      });
      channel.on('open',()=>{
        if (host) { game = newHand(); revision++; latest = snapshot(mySeat); channel.send(snapshot(1-mySeat)); }
      });
    }
    instance.on('error',fail);
    instance.on('connection',channel=>{if(host) wire(channel); else channel.close();});
    instance.on('open',()=>{ if (host) ready(); else wire(instance.connect(prefix+code,{reliable:true,metadata:{seat}})); });
  }).catch(err=>{disconnect();throw err;});
  return {code,key:'peer-room',seat};
}
export async function request(path,data) {
  if (!peer || peer.destroyed) throw Object.assign(Error(delayError),{status:404});
  if (!data) return latest;
  if (!conn?.open) throw Error(delayError);
  if (host) { perform(mySeat,path,data); return latest; }
  return new Promise((resolve,reject)=>{
    const timer = setTimeout(()=>{pending=null;reject(Error(delayError));},12000);
    pending = {resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}};
    conn.send({path,data});
  });
}
