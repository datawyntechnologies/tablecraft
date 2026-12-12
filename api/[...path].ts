import { app } from '../server.js';

// Catch-all serverless function: preserves the original /api/* path in req.url
// so the Express routes registered in server.ts match directly.
//
// Notes for the Vercel deployment:
// - WebSocket (/ws) is not supported on serverless; the client falls back to
//   polling GET /api/realtime/events automatically.
// - MONGODB_URI, SESSION_SECRET and CORS_ORIGINS/APP_URL/FRONTEND_URL must be
//   set in the Vercel project environment.
export const config = {
  api: {
    bodyParser: false,
  },
};

export default app;
