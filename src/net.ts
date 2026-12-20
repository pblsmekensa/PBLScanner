/*
 * Utilitas jaringan dasar yang dipakai berulang oleh service dan API.
 */
import * as Application from "expo-application";

// Versi aplikasi yang terpasang; dikirim ke server lewat header/auth untuk cek versi
export function appVersion(): string {
  return Application.nativeApplicationVersion ?? "0.0.0";
}

/*
 * fetch bawaan tidak punya timeout, jadi request bisa menggantung
 * selamanya di jaringan buruk. Di sini request dibatalkan lewat
 * AbortController jika melewati `timeoutMs`.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    // Timer selalu dibersihkan, baik sukses maupun gagal
    clearTimeout(timer);
  }
}

// Membedakan error karena timeout (abort) dari error jaringan lain
export const isAbortError = (e: unknown): boolean =>
  e instanceof Error && e.name === "AbortError";
