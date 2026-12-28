// At Cloudflare: DB is the D1 database (migrations/), OWNER_CODE a secret, ROOMS the
// rooms where people ride together (a Durable Object each).
import { DurableObject } from 'cloudflare:workers';
import { answer, handle } from './app.js';
import { admit } from './meets.js';
import { watchDoor } from './lives.js';
import * as road from './room.js';
import * as stand from './stand.js';

// (the same rooms for those who ride together and for those who watch one rider)
const how = (who) => (who && who.stand ? stand : road);

export default {
  async fetch(request, env) {
    if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return handle(request, env);
    return answer(async () => {
      const { room, who } = (await watchDoor(request, env)) || (await admit(request, env));
      return env.ROOMS.getByName(room).fetch('https://room/', { headers: { upgrade: 'websocket', 'x-who': encodeURIComponent(JSON.stringify(who)) } });
    });
  },
};

export class Room extends DurableObject {
  memory = {};
  // A connection with what hangs on it: it is still there after the room has slept
  one(ws) {
    return {
      ws,
      get data() {
        return ws.deserializeAttachment();
      },
      set data(v) {
        ws.serializeAttachment(v);
      },
      send: (t) => ws.send(t),
      close: (code, why) => ws.close(code, why),
    };
  }
  all() {
    return this.ctx.getWebSockets().map((ws) => this.one(ws));
  }
  async fetch(request) {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const x = this.one(server);
    const who = JSON.parse(decodeURIComponent(request.headers.get('x-who')));
    how(who).enter(this.all().filter((o) => o.ws !== server), x, who, Date.now());
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, text) {
    const x = this.one(ws);
    how(x.data).hear(this.all(), x, text, Date.now(), this.memory);
  }
  webSocketClose(ws) {
    const x = this.one(ws);
    how(x.data).gone(this.all(), x);
  }
  webSocketError(ws) {
    this.webSocketClose(ws);
  }
}
