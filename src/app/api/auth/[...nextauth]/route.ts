import NextAuth from "next-auth";
import { buildAuthOptions } from "../../../../lib/authOptions";

// Build options per request so newly added GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in .env take effect immediately
async function handler(req: Request, ctx: { params: Promise<{ nextauth: string[] }> }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (NextAuth(buildAuthOptions()) as any)(req, ctx);
}

export { handler as GET, handler as POST };
