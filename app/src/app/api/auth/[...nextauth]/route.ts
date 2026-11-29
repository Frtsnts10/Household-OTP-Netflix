import NextAuth, { AuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { parsePreferences } from "@/lib/preferences";
import { errorMessage } from "@/lib/errors";
import { RATE_LIMITS, clearAttempts, getClientIp, getRetryAfter, recordAttempt } from "@/lib/rateLimit";
// A householdotp_users document as the login reads it.
type StoredUser = {
  username: string;
  password: string;
  name?: string;
  role?: string;
  household_only?: boolean;
  preferences?: unknown;
  two_factor_enabled?: boolean;
  two_factor_secret?: string;
};

export const authOptions: AuthOptions = {
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
        twoFactorToken: { label: "2FA Token", type: "text" }
      },
      async authorize(credentials, req) {
        const { username, password, twoFactorToken } = credentials || {};
        
        if (!username || !password) return null;

        const limitKey = `${getClientIp(req?.headers ?? {})}|${username}`;
        const retryAfter = await getRetryAfter(RATE_LIMITS.login, limitKey);
        if (retryAfter > 0) throw new Error(`TOO_MANY_ATTEMPTS:${retryAfter}`);

        try {
          const { adminDb } = await import('@/lib/firebaseAdmin');
          const bcrypt = await import('bcryptjs');

          const usersRef = adminDb.collection('householdotp_users');
          const snapshot = await usersRef.where('username', '==', username).get();

          if (snapshot.empty) {
            await recordAttempt(RATE_LIMITS.login, limitKey);
            throw new Error("Username atau password salah");
          }

          const doc = snapshot.docs[0];
          const userDoc = { id: doc.id, ...(doc.data() as StoredUser) };

          const isValid = await bcrypt.compare(password, userDoc.password);
          if (!isValid) {
            await recordAttempt(RATE_LIMITS.login, limitKey);
            throw new Error("Username atau password salah");
          }

          // 2FA Check
          if (userDoc.two_factor_enabled && userDoc.two_factor_secret) {
            if (!twoFactorToken) {
              throw new Error("2FA_REQUIRED");
            }
            const speakeasy = await import('speakeasy');
            const is2faValid = speakeasy.totp.verify({
                secret: userDoc.two_factor_secret,
                encoding: 'base32',
                token: twoFactorToken,
                window: 1
            });
            if (!is2faValid) {
               await recordAttempt(RATE_LIMITS.login, limitKey);
               throw new Error("INVALID_2FA_CODE");
            }
          }

          await clearAttempts(RATE_LIMITS.login, limitKey);

          return { 
            id: userDoc.id, 
            name: userDoc.name, 
            role: userDoc.role, 
            username: userDoc.username,
            household_only: userDoc.household_only,
            preferences: parsePreferences(userDoc.preferences),
            two_factor_enabled: userDoc.two_factor_enabled
          };
        } catch (error) {
          console.error("Login error:", error);
          throw new Error(errorMessage(error));
        }
      }
    })
  ],
  pages: {
    signIn: "/login",
  },
  session: {
    strategy: "jwt",
  },
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (trigger === "update" && session?.preferences) {
        token.preferences = session.preferences;
      }
      if (trigger === "update" && session?.two_factor_enabled !== undefined) {
        token.two_factor_enabled = session.two_factor_enabled;
      }
      if (user) {
        token.role = user.role;
        token.id = user.id;
        token.username = user.username;
        token.household_only = user.household_only;
        token.preferences = user.preferences;
        token.two_factor_enabled = user.two_factor_enabled;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.id) {
        session.user.role = token.role;
        session.user.id = token.id;
        session.user.username = token.username;
        session.user.household_only = token.household_only;
        session.user.preferences = token.preferences;
        session.user.two_factor_enabled = token.two_factor_enabled;
      }
      return session;
    }
  },
  secret: process.env.NEXTAUTH_SECRET,
};

const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };
