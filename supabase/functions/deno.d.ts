// Ambient Deno runtime declarations for IDE TypeScript tooling.
// Ignored by Deno CLI / Supabase Edge Runtime during deployment.
export {};

declare global {
  namespace Deno {
    export const env: {
      get(key: string): string | undefined;
    };
    export function serve(
      handler: (req: Request) => Response | Promise<Response>
    ): unknown;
  }
}
