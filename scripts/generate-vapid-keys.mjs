// Prints a fresh VAPID key pair for web push. Nothing is written to disk.
//   node scripts/generate-vapid-keys.mjs [mailto:you@example.org]
// Copy the three lines into the server environment, then switch the
// feature flag push.enabled on in Admin -> Feature flags.
import { generateVAPIDKeys } from "web-push";

const { publicKey, privateKey } = generateVAPIDKeys();
const subject = process.argv[2] || "mailto:admin@example.org";
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log(`VAPID_SUBJECT=${subject}`);
console.error("\nKeep VAPID_PRIVATE_KEY secret. Changing the pair later signs every device out of push.");
