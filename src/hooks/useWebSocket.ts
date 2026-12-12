import { useEffect, useRef } from 'react';
import type { WsEvent } from '../shared/types';

type Listener = {
  rooms: Set<string>;
  onEvent: (event: WsEvent) => void;
};

// Single shared multiplexed WebSocket per browser tab to cut concurrent socket count in half
let sharedSocket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempts = 0;
const listeners = new Set<Listener>();
const activeRoomCounts = new Map<string, number>();

function sendFrame(payload: { type: 'subscribe' | 'unsubscribe'; room: string }): void {
  if (sharedSocket && sharedSocket.readyState === WebSocket.OPEN) {
    sharedSocket.send(JSON.stringify(payload));
  }
}

function ensureSocket(): void {
  if (typeof window === 'undefined') return;
  if (activeRoomCounts.size === 0) return;
  if (sharedSocket && (sharedSocket.readyState === WebSocket.OPEN || sharedSocket.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const rooms = Array.from(activeRoomCounts.keys());
  const query = rooms.map((r) => `room=${encodeURIComponent(r)}`).join('&');
  const ws = new WebSocket(`${proto}//${window.location.host}/ws?${query}`);
  sharedSocket = ws;

  ws.onopen = () => {
    reconnectAttempts = 0;
    // Sync any rooms subscribed while connecting
    for (const room of activeRoomCounts.keys()) {
      ws.send(JSON.stringify({ type: 'subscribe', room }));
    }
  };

  ws.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(msg.data) as WsEvent;
      for (const listener of listeners) {
        listener.onEvent(parsed);
      }
    } catch {
      // ignore malformed messages
    }
  };

  ws.onclose = () => {
    if (sharedSocket === ws) {
      sharedSocket = null;
    }
    if (activeRoomCounts.size > 0 && !reconnectTimer) {
      // Exponential backoff + random jitter prevents thundering-herd reconnect spikes
      const base = Math.min(15_000, 1500 * Math.pow(1.5, reconnectAttempts));
      const jitter = Math.floor(Math.random() * 1000);
      reconnectAttempts += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        ensureSocket();
      }, base + jitter);
    }
  };

  ws.onerror = () => {
    // Let onclose handle cleanup & backoff
  };
}

function retainRooms(rooms: string[]): void {
  for (const room of rooms) {
    const prev = activeRoomCounts.get(room) || 0;
    activeRoomCounts.set(room, prev + 1);
    if (prev === 0) {
      sendFrame({ type: 'subscribe', room });
    }
  }
  ensureSocket();
}

function releaseRooms(rooms: string[]): void {
  for (const room of rooms) {
    const prev = activeRoomCounts.get(room) || 0;
    if (prev <= 1) {
      activeRoomCounts.delete(room);
      sendFrame({ type: 'unsubscribe', room });
    } else {
      activeRoomCounts.set(room, prev - 1);
    }
  }
  if (activeRoomCounts.size === 0) {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (sharedSocket) {
      sharedSocket.close();
      sharedSocket = null;
    }
  }
}

export function useWebSocket(rooms: string[], onEvent: (event: WsEvent) => void): void {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const roomsKey = rooms.filter(Boolean).sort().join('|');

  const prevRoomsRef = useRef<string[]>([]);

  useEffect(() => {
    const nextList = roomsKey ? roomsKey.split('|') : [];
    const prevList = prevRoomsRef.current;

    const toAdd = nextList.filter((r) => !prevList.includes(r));
    const toRemove = prevList.filter((r) => !nextList.includes(r));

    if (!roomsKey) {
      if (toRemove.length > 0) {
        releaseRooms(toRemove);
      }
      prevRoomsRef.current = [];
      return;
    }

    const listener: Listener = {
      rooms: new Set(nextList),
      onEvent: (evt) => onEventRef.current(evt),
    };

    listeners.add(listener);
    if (toAdd.length > 0) retainRooms(toAdd);
    if (toRemove.length > 0) releaseRooms(toRemove);
    prevRoomsRef.current = nextList;

    return () => {
      listeners.delete(listener);
      releaseRooms(nextList);
      prevRoomsRef.current = [];
    };
  }, [roomsKey]);
}
