// Message of an unknown thrown value, for API error responses.
export function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}
