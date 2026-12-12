import { useEffect, useRef } from 'react';
import { apiUrl, apiWebSocketUrl } from '../api';
import type { WsEvent } from '../shared/types';

type Listener = {
  rooms: Set<string>;
  onEvent: (event: WsEvent) => void;
};

// Single shared multiplexed WebSocket per browser tab to cut concurrent socket count in half
let sharedSocket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempts = 0;
let wsFailedPermanently = false;
let socketEverOpened = false;
const listeners = new Set<Listener>();
const activeRoomCounts = new Map<string, number>();

// Polling fallback for deployments without WebSocket support (e.g. Vercel)
let pollTimer: ReturnType<typeof setInterval> | null = null;
let pollSince = 0;
const authTokenGetters = new Set<() => string | null>();

function authToken(): string | null {
  for (const getter of authTokenGetters) {
    const token = getter();
    if (token) return token;
  }
  return null;
}

function dispatchEvent(evt: WsEvent): void {
  for (const listener of listeners) {
    listener.onEvent(evt);
  }
}

function sendFrame(payload: { type: 'subscribe' | 'unsubscribe'; room: string }): void {
  if (sharedSocket && sharedSocket.readyState === WebSocket.OPEN) {
    sharedSocket.send(JSON.stringify(payload));
  }
}

function stopPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function pollOnce(): Promise<void> {
  if (activeRoomCounts.size === 0) return;
  const rooms = Array.from(activeRoomCounts.keys()).join(',');
  const headers: Record<string, string> = {};
  const token = authToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(
      apiUrl(`/api/realtime/events?rooms=${encodeURIComponent(rooms)}&since=${pollSince}`),
      { headers }
    );
    if (!res.ok) return;
    const data = (await res.json()) as {
      events?: Array<WsEvent & { createdAt?: string }>;
      serverTime?: number;
    };
    const serverTime = typeof data.serverTime === 'number' ? data.serverTime : Date.now();
    let maxCreated = 0;
    for (const evt of data.events ?? []) {
      if (evt?.type) dispatchEvent(evt);
      const ts = evt?.createdAt ? Date.parse(evt.createdAt) : 0;
      if (ts > maxCreated) maxCreated = ts;
    }
    // Advance the cursor to the newest event (or server time when none), so
    // the next poll only fetches fresh events. $gt is exclusive server-side.
    pollSince = maxCreated > pollSince ? maxCreated : serverTime;
  } catch {
    // Network hiccup: try again on the next tick
  }
}

function startPolling(): void {
  if (pollTimer || activeRoomCounts.size === 0) return;
  // Only deliver events created after polling starts — never replay history
  pollSince = Date.now();
  pollTimer = setInterval(() => {
    void pollOnce();
  }, 4000);
  void pollOnce();
}

function ensureRealtime(): void {
  if (activeRoomCounts.size === 0) return;
  if (wsFailedPermanently) {
    startPolling();
    return;
  }
  ensureSocket();
}

function ensureSocket(): void {
  if (typeof window === 'undefined') return;
  if (activeRoomCounts.size === 0) return;
  if (wsFailedPermanently) {
    startPolling();
    return;
  }
  if (sharedSocket && (sharedSocket.readyState === WebSocket.OPEN || sharedSocket.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const rooms = Array.from(activeRoomCounts.keys());
  const query = rooms.map((r) => `room=${encodeURIComponent(r)}`).join('&');
  const ws = new WebSocket(`${apiWebSocketUrl(`/ws?${query}`)}`);
  sharedSocket = ws;
  let opened = false;

  ws.onopen = () => {
    opened = true;
    socketEverOpened = true;
    reconnectAttempts = 0;
    stopPolling();
    // Sync any rooms subscribed while connecting
    for (const room of activeRoomCounts.keys()) {
      ws.send(JSON.stringify({ type: 'subscribe', room }));
    }
  };

  ws.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(msg.data) as WsEvent;
      dispatchEvent(parsed);
    } catch {
      // ignore malformed messages
    }
  };

  ws.onclose = () => {
    if (sharedSocket === ws) {
      sharedSocket = null;
    }
    if (activeRoomCounts.size === 0) return;

    if (!opened && !socketEverOpened) {
      // Connection never established (e.g. serverless host without /ws):
      // after a couple of fast failures, switch to polling permanently.
      reconnectAttempts += 1;
      if (reconnectAttempts >= 2) {
        wsFailedPermanently = true;
        startPolling();
        return;
      }
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        ensureSocket();
      }, 1000);
      return;
    }

    // Socket opened before but dropped: bridge the gap with polling and keep
    // retrying the socket with exponential backoff + jitter.
    startPolling();
    if (!reconnectTimer) {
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
  ensureRealtime();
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
    stopPolling();
    if (sharedSocket) {
      sharedSocket.close();
      sharedSocket = null;
    }
  }
}

export function useWebSocket(
  rooms: string[],
  onEvent: (event: WsEvent) => void,
  getAuthToken?: () => string | null
): void {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const getAuthTokenRef = useRef(getAuthToken);
  getAuthTokenRef.current = getAuthToken;

  useEffect(() => {
    const getter = () => getAuthTokenRef.current?.() ?? null;
    authTokenGetters.add(getter);
    return () => {
      authTokenGetters.delete(getter);
    };
  }, []);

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
