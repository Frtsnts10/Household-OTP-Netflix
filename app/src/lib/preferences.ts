// Preferences are stored in Firestore as a JSON string of category names.
export function parsePreferences(value: unknown): string[] | undefined {
    if (Array.isArray(value)) return value.filter((p): p is string => typeof p === "string");
    if (typeof value !== "string") return undefined;
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : undefined;
    } catch {
        return undefined;
    }
}
