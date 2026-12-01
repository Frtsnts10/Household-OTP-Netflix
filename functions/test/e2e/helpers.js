// Shared setup for tests that run against the Firestore emulator
// (FIRESTORE_EMULATOR_HOST set, e.g. by `firebase emulators:exec`).
const path = require("node:path");

const PROJECT = process.env.GCLOUD_PROJECT || "demo-test";
const emulator = process.env.FIRESTORE_EMULATOR_HOST;

async function clearFirestore() {
    await fetch(`http://${emulator}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
}

// Replaces imapflow with a fake server. `mailboxes` maps an account address to its
// unread messages ({ uid, from, subject, body }), or to { loginError: "text" } to
// reject the login like imapflow does. Like the real client, the fake refuses other
// commands while a fetch is streaming.
function installFakeImap(mailboxes) {
    const calls = { logins: [], flagged: [] };
    class FakeImap {
        constructor(options) {
            this.user = options.auth.user;
            calls.logins.push({ user: options.auth.user, pass: options.auth.pass });
            this.fetching = false;
        }
        on() {}
        async connect() {
            const box = mailboxes[this.user];
            if (box && box.loginError) {
                throw Object.assign(new Error("Command failed"), { authenticationFailed: true, responseText: box.loginError });
            }
            if (box && box.connectError) throw new Error(box.connectError);
        }
        async getMailboxLock() { return { release() {} }; }
        async *fetch(query, options) {
            if (!options.uid) throw new Error("fetch without uid");
            this.fetching = true;
            for (const m of Array.isArray(mailboxes[this.user]) ? mailboxes[this.user] : []) {
                const source = Buffer.from(`From: ${m.from}\r\nSubject: ${m.subject}\r\nContent-Type: text/plain\r\n\r\n${m.body}\r\n`);
                const [name, address] = m.from.includes("<") ? m.from.split(/\s*<|>/) : ["", m.from];
                yield { uid: m.uid, envelope: { from: [{ address, name }] }, source };
            }
            this.fetching = false;
        }
        async messageFlagsAdd(range, flags, options) {
            if (this.fetching) throw new Error("IMAP command while a fetch is streaming");
            calls.flagged.push({ user: this.user, range, flags, options });
        }
        async logout() {}
    }
    const resolved = require.resolve("imapflow", { paths: [path.join(__dirname, "../..")] });
    require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: { ImapFlow: FakeImap } };
    return calls;
}

module.exports = { emulator, clearFirestore, installFakeImap };
