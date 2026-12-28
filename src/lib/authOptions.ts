import crypto from "crypto";
import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import FacebookProvider from "next-auth/providers/facebook";
import { prisma } from "./prisma";
import bcrypt from "bcryptjs";

export function buildAuthOptions(): NextAuthOptions {
  const googleClientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const googleClientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  const hasGoogleOAuth =
    Boolean(googleClientId && googleClientSecret) &&
    !googleClientId.startsWith("PASTE_") &&
    !googleClientSecret.startsWith("PASTE_");

  const facebookClientId = (process.env.FACEBOOK_CLIENT_ID || "").trim();
  const facebookClientSecret = (process.env.FACEBOOK_CLIENT_SECRET || "").trim();
  const hasFacebookOAuth =
    Boolean(facebookClientId && facebookClientSecret) &&
    !facebookClientId.startsWith("PASTE_") &&
    !facebookClientSecret.startsWith("PASTE_");

  return {
    providers: [
      ...(hasGoogleOAuth
        ? [
            GoogleProvider({
              clientId: googleClientId,
              clientSecret: googleClientSecret,
              authorization: {
                params: {
                  prompt: "select_account",
                },
              },
            }),
          ]
        : []),
      ...(hasFacebookOAuth
        ? [
            FacebookProvider({
              clientId: facebookClientId,
              clientSecret: facebookClientSecret,
              authorization: {
                params: {
                  scope: "public_profile,email",
                },
              },
            }),
          ]
        : []),
      CredentialsProvider({
        name: "Credentials",
        credentials: {
          email: { label: "Email", type: "email" },
          password: { label: "Password", type: "password" },
        },
        async authorize(credentials) {
          if (!credentials?.email || !credentials?.password) {
            throw new Error("Missing email or password");
          }

          const email = credentials.email.toLowerCase().trim();
          const user = await prisma.user.findUnique({
            where: { email },
          });

          if (!user || user.isGuest) {
            throw new Error("Invalid credentials");
          }

          const isPasswordValid = await bcrypt.compare(credentials.password, user.password);

          if (!isPasswordValid) {
            throw new Error("Invalid credentials");
          }

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
          };
        },
      }),
    ],
    callbacks: {
      async signIn({ user, account, profile }) {
        if (account?.provider === "google" || account?.provider === "facebook") {
          const oauthProfile = profile as
            | { email?: string; email_verified?: boolean; name?: string }
            | undefined;

          const rawEmail = user.email || oauthProfile?.email;
          if (!rawEmail) {
            return false;
          }
          if (account.provider === "google" && oauthProfile?.email_verified === false) {
            return false;
          }

          const email = rawEmail.toLowerCase().trim();
          if (email.endsWith("@guest.gogreen.local")) {
            return false;
          }

          const displayName = (user.name || oauthProfile?.name || email.split("@")[0]).trim();

          const existingUser = await prisma.user.findUnique({
            where: { email },
          });

          if (existingUser) {
            // Link cleanly to existing account by verified email (upgrade guest record if applicable, preserve role)
            if (existingUser.isGuest || (!existingUser.name && displayName)) {
              await prisma.user.update({
                where: { id: existingUser.id },
                data: {
                  isGuest: false,
                  ...(existingUser.name ? {} : { name: displayName }),
                },
              });
            }
            user.id = existingUser.id;
            user.role = existingUser.role;
            user.name = existingUser.name || displayName;
          } else {
            // Create new verified USER account with a random strong password hash
            const generatedPasswordHash = await bcrypt.hash(
              crypto.randomBytes(32).toString("hex"),
              10
            );
            const createdUser = await prisma.user.create({
              data: {
                email,
                name: displayName,
                password: generatedPasswordHash,
                role: "USER",
                isGuest: false,
              },
            });
            user.id = createdUser.id;
            user.role = createdUser.role;
            user.name = createdUser.name;
          }
        }
        return true;
      },
      async jwt({ token, user, account }) {
        if (user) {
          token.id = user.id;
          token.role = user.role || "USER";
        }

        // Defensive lookup if OAuth callback populated email before user.id attached
        if (
          (account?.provider === "google" || account?.provider === "facebook") &&
          token.email &&
          (!token.id || !token.role)
        ) {
          const dbUser = await prisma.user.findUnique({
            where: { email: String(token.email).toLowerCase().trim() },
            select: { id: true, role: true, name: true },
          });
          if (dbUser) {
            token.id = dbUser.id;
            token.role = dbUser.role;
            if (dbUser.name) token.name = dbUser.name;
          }
        }

        return token;
      },
      async session({ session, token }) {
        if (session.user) {
          session.user.id = token.id as string;
          session.user.role = token.role as string;
        }
        return session;
      },
    },
    pages: {
      signIn: "/login",
    },
    session: {
      strategy: "jwt",
    },
    secret: process.env.NEXTAUTH_SECRET,
  };
}

export const authOptions: NextAuthOptions = buildAuthOptions();
