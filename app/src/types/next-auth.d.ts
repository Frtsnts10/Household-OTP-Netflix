import type { DefaultSession } from "next-auth";

// Fields the credentials provider adds to the user, JWT and session.
declare module "next-auth" {
    interface User {
        id: string;
        role?: string;
        username?: string;
        household_only?: boolean;
        preferences?: string[];
        two_factor_enabled?: boolean;
    }
    interface Session {
        user: Pick<User, "id" | "role" | "username" | "household_only" | "preferences" | "two_factor_enabled"> & DefaultSession["user"];
    }
}

declare module "next-auth/jwt" {
    interface JWT {
        id?: string;
        role?: string;
        username?: string;
        household_only?: boolean;
        preferences?: string[];
        two_factor_enabled?: boolean;
    }
}
