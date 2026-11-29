// The worker's tests load modules that read Deno's environment; this is as much of Deno as they touch.
declare const Deno: { env: { get(name: string): string | undefined } }
