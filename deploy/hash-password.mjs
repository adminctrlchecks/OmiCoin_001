// Reads ONE password from standard input and prints its salted scrypt hash, using the same code as the web app
// (src/server/password.ts), so the stored format is identical. Used by deploy/set-password.sh; needs Node 22.18+
// (runs the .ts file directly). The password is never an argument, so it never appears in a process list.
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const pw = Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
if (pw.length < 8 || pw.length > 72) { console.error("Password must be 8 to 72 characters."); process.exit(2); }
const { hashPassword } = await import(new URL("../src/server/password.ts", import.meta.url).href);
process.stdout.write(await hashPassword(pw));
