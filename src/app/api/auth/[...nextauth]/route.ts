import NextAuth from "next-auth";
import { buildAuthOptions } from "../../../../lib/authOptions";

// Build options per request and guard production deployments (e.g. Netlify) against
// accidental localhost NEXTAUTH_URL values or missing AUTH_TRUST_HOST.
async function handler(req: Request, ctx: { params: Promise<{ nextauth: string[] }> }) {
  if (process.env.NODE_ENV === "production") {
    process.env.AUTH_TRUST_HOST = "true";
    const configuredUrl = (process.env.NEXTAUTH_URL || "").trim();
    if (!configuredUrl || configuredUrl.includes("localhost") || configuredUrl.includes("127.0.0.1")) {
      const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
      const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
      if (forwardedHost && !forwardedHost.includes("localhost")) {
        process.env.NEXTAUTH_URL = `${forwardedProto}://${forwardedHost}`;
      } else if (process.env.URL && !process.env.URL.includes("localhost")) {
        process.env.NEXTAUTH_URL = process.env.URL;
      } else {
        process.env.NEXTAUTH_URL = "https://www.gogreennursery.in";
      }
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (NextAuth(buildAuthOptions()) as any)(req, ctx);
}

export { handler as GET, handler as POST };
