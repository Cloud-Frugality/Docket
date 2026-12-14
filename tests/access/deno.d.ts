// The Edge Functions' handlers read their settings through Deno. The action tests load those handlers in
// Node, where setup.ts stands in for it; this tells the type-check it is there.
declare const Deno: { env: { get(name: string): string | undefined } }
