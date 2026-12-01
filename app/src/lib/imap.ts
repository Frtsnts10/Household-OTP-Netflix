import { ImapFlow } from "imapflow";

// Logs in and out once, to check credentials before they are stored. Throws on failure.
export async function verifyImapLogin(host: string, port: number, user: string, pass: string): Promise<void> {
    const client = new ImapFlow({ host, port, secure: true, auth: { user, pass }, logger: false });
    await client.connect();
    await client.logout();
}
