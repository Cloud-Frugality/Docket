// The handlers the action tests load were written for Deno and read one setting through it as they load
// (the allowed origins). Node has no Deno, so this gives them the environment by that name.
const scope = globalThis as { Deno?: unknown }
scope.Deno ??= { env: { get: (name: string) => process.env[name] } }
