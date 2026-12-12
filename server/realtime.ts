import type { Server as HttpServer } from 'http';
import mongoose from 'mongoose';
import { WebSocketServer, WebSocket } from 'ws';
import type { WsEvent } from '../src/shared/types.js';
import { isMongoConnected } from './store.js';

// Vercel/serverless has no persistent WebSocket transport, so every broadcast
// is also appended to Mongo (short TTL) and served via GET /api/realtime/events.
const RealtimeEventSchema = new mongoose.Schema(
  {
    rooms: { type: [String], required: true },
    type: { type: String, required: true },
    vendorId: { type: String },
    orderId: { type: String },
    payload: { type: mongoose.Schema.Types.Mixed },
    createdAt: { type: Date, default: Date.now, expires: 900 },
  },
  { timestamps: false }
);

const RealtimeEventModel =
  mongoose.models.TableCraftRealtimeEvent ||
  mongoose.model('TableCraftRealtimeEvent', RealtimeEventSchema);

function persistBroadcastEvent(event: WsEvent, targetRooms: string[]): void {
  if (!isMongoConnected() || targetRooms.length === 0) return;
  RealtimeEventModel.create({
    rooms: targetRooms,
    type: event.type,
    vendorId: event.vendorId,
    orderId: event.orderId,
    payload: event.payload,
    createdAt: new Date(),
  }).catch(() => {
    // Best-effort: realtime delivery must never break the request path
  });
}

export interface StoredRealtimeEvent {
  type: WsEvent['type'];
  vendorId?: string;
  orderId?: string;
  payload: unknown;
  createdAt: string;
}

export async function fetchEventsSince(
  rooms: string[],
  since: Date,
  until: Date
): Promise<StoredRealtimeEvent[]> {
  if (!isMongoConnected() || rooms.length === 0) return [];
  const docs = await RealtimeEventModel.find({
    rooms: { $in: rooms },
    createdAt: { $gt: since, $lte: until },
  })
    .sort({ createdAt: 1 })
    .limit(200)
    .lean();
  return docs.map((d) => {
    const doc = d as {
      type: WsEvent['type'];
      vendorId?: string;
      orderId?: string;
      payload: unknown;
      createdAt: Date;
    };
    return {
      type: doc.type,
      vendorId: doc.vendorId,
      orderId: doc.orderId,
      payload: doc.payload,
      createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : String(doc.createdAt),
    };
  });
}

interface ClientMeta {
  ws: WebSocket;
  rooms: Set<string>;
  alive: boolean;
}

const clients = new Set<ClientMeta>();
const roomClients = new Map<string, Set<ClientMeta>>();
let heartbeat: ReturnType<typeof setInterval> | null = null;

function subscribeClientToRoom(meta: ClientMeta, room: string): void {
  if (!room || meta.rooms.has(room)) return;
  meta.rooms.add(room);
  let set = roomClients.get(room);
  if (!set) {
    set = new Set<ClientMeta>();
    roomClients.set(room, set);
  }
  set.add(meta);
}

function unsubscribeClientFromRoom(meta: ClientMeta, room: string): void {
  if (!meta.rooms.delete(room)) return;
  const set = roomClients.get(room);
  if (set) {
    set.delete(meta);
    if (set.size === 0) roomClients.delete(room);
  }
}

function removeClient(meta: ClientMeta): void {
  for (const room of meta.rooms) {
    const set = roomClients.get(room);
    if (set) {
      set.delete(meta);
      if (set.size === 0) roomClients.delete(room);
    }
  }
  meta.rooms.clear();
  clients.delete(meta);
  if (clients.size === 0 && heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
  }
}

function ensureHeartbeat(): void {
  if (heartbeat) return;
  heartbeat = setInterval(() => {
    for (const meta of clients) {
      if (!meta.alive || meta.ws.readyState !== WebSocket.OPEN) {
        removeClient(meta);
        meta.ws.terminate();
        continue;
      }
      meta.alive = false;
      meta.ws.ping();
    }
  }, 30_000);
}

export function attachWebSocketServer(server: HttpServer): void {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    perMessageDeflate: false, // Skip per-frame zlib CPU overhead under 1,000+ connections
    maxPayload: 32 * 1024,
  });

  wss.on('connection', (ws, req) => {
    const meta: ClientMeta = { ws, rooms: new Set(), alive: true };
    clients.add(meta);
    ensureHeartbeat();

    try {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const initialRooms = url.searchParams.getAll('room');
      for (const r of initialRooms) {
        if (r) subscribeClientToRoom(meta, r);
      }
    } catch {
      // ignore malformed URL
    }

    ws.on('pong', () => {
      meta.alive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; room?: string };
        if (msg.type === 'subscribe' && typeof msg.room === 'string' && msg.room.length > 0) {
          subscribeClientToRoom(meta, msg.room);
        } else if (msg.type === 'unsubscribe' && typeof msg.room === 'string') {
          unsubscribeClientFromRoom(meta, msg.room);
        }
      } catch {
        // ignore invalid frames
      }
    });

    ws.on('close', () => {
      removeClient(meta);
    });

    ws.on('error', () => {
      removeClient(meta);
    });
  });

}

export function broadcastEvent(event: WsEvent, targetRooms: string[]): void {
  if (targetRooms.length === 0) return;
  persistBroadcastEvent(event, targetRooms);

  // Fast O(k) room lookup instead of scanning all connected sockets
  const recipients = new Set<ClientMeta>();
  for (const room of targetRooms) {
    const set = roomClients.get(room);
    if (!set) continue;
    for (const meta of set) {
      recipients.add(meta);
    }
  }
  if (recipients.size === 0) return;

  const serialized = JSON.stringify(event);
  for (const client of recipients) {
    if (client.ws.readyState === WebSocket.OPEN && client.ws.bufferedAmount < 512 * 1024) {
      client.ws.send(serialized);
    }
  }
}
