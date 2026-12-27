// Supabase tokens for a whole organisation are kept sealed, so a copy of the table alone gives nobody anything.
// SEAL_KEY is 32 random bytes in base64, set as a function secret and nowhere else.

async function key(): Promise<CryptoKey> {
  const raw = Uint8Array.from(atob(Deno.env.get("SEAL_KEY") ?? ""), (c) => c.charCodeAt(0));
  if (raw.length !== 32) throw new Error("SEAL_KEY must be 32 bytes in base64.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), new TextEncoder().encode(text)));
  return "v1:" + btoa(String.fromCharCode(...iv, ...sealed));
}

export async function open(stored: string): Promise<string> {
  if (!stored.startsWith("v1:")) throw new Error("Not a sealed value.");
  const bytes = Uint8Array.from(atob(stored.slice(3)), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, await key(), bytes.slice(12));
  return new TextDecoder().decode(plain);
}
