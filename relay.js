import {generateSecretKey,getPublicKey,finalizeEvent,verifyEvent,cipher} from './relay-crypto.js';

// Short-lived relay events. Hands and moves are encrypted for the opposite browser.
const endpoints=['wss://nos.lol','wss://relay.primal.net'];
const topic='4f5f4d872d084d87ac18fabb58a693ff';
const kind=21134;
export function connectRelay(onMessage,onReady) {
  const secret=generateSecretKey(), id=getPublicKey(secret);
  const sockets=new Set(),seen=new Set(),timers=new Set();
  let closed=false;
  function send(message,to) {
    if(closed || !sockets.size) return;
    const content=JSON.stringify(message);
    const tags=[['t',topic]];
    if(to) tags.push(['p',to]);
    const event=finalizeEvent({kind,tags,created_at:Math.floor(Date.now()/1000),
      content:to ? cipher.encrypt(content,cipher.utils.getConversationKey(secret,to)) : content},secret);
    for(const socket of sockets) if(socket.readyState===1) socket.send(JSON.stringify(['EVENT',event]));
  }
  const all=new Set();
  function open(url) {
    if(closed) return;
    const socket=new WebSocket(url), sub=crypto.randomUUID();
    all.add(socket);
    socket.onopen=()=>socket.send(JSON.stringify(['REQ',sub,{kinds:[kind],'#t':[topic],limit:0}]));
    socket.onmessage=({data})=>{
      try {
        const [type,subscription,event]=JSON.parse(data);
        if(subscription!==sub) return;
        if(type==='EOSE'){sockets.add(socket);onReady();return;}
        if(type!=='EVENT' || event.kind!==kind || event.pubkey===id || seen.has(event.id) ||
          Math.abs(Date.now()/1000-event.created_at)>90 || !event.tags.some(t=>t[0]==='t' && t[1]===topic)) return;
        const recipient=event.tags.find(t=>t[0]==='p');
        if(recipient && recipient[1]!==id || !verifyEvent(event)) return;
        seen.add(event.id);if(seen.size>512) seen.delete(seen.values().next().value);
        const raw=recipient ? cipher.decrypt(event.content,cipher.utils.getConversationKey(secret,event.pubkey)) : event.content;
        if(/[<>&]/.test(raw)) return;
        onMessage(JSON.parse(raw),event.pubkey,!!recipient);
      } catch { /* Ignore unrelated or malformed messages. */ }
    };
    socket.onclose=()=>{
      all.delete(socket);sockets.delete(socket);
      if(!closed){const t=setTimeout(()=>{timers.delete(t);open(url);},3000);timers.add(t);}
    };
  }
  endpoints.forEach(open);
  return {send, close(){closed=true;for(const t of timers)clearTimeout(t);for(const s of all)s.close();}};
}
