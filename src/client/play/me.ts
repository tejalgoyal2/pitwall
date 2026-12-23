import { useEffect, useState } from "react";
// Who you are in a friend room. The secret stays in this browser and is only ever
// sent to the room itself; everyone else sees a hash of it, so nobody can play as you.
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
let memo: string | null = null;
export const secret = () => { memo ??= get("pw-key"); if (!memo) { memo = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join(""); set("pw-key", memo); } return memo; };
export async function publicId(key: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`pit-wall:${key}`)); return Array.from(new Uint8Array(d).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join(""); }
export function useMyId() { const [id, setId] = useState<string | null>(null); useEffect(() => { void publicId(secret()).then(setId); }, []); return id; }
export const savedName = () => get("pw-name") ?? "";
export const saveName = (n: string) => set("pw-name", n);
