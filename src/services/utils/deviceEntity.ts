/*
 * Mengurus identitas perangkat dan status "diblokir admin".
 * ID perangkat dikirim ke server agar admin bisa memblokir perangkat tertentu;
 * status blokir disimpan di Observable supaya seluruh app (gate, socket, UI)
 * bereaksi bersamaan saat perangkat diblokir/dibuka blokirnya.
 */
import { Platform } from "react-native";
import * as Application from "expo-application";
import { Observable } from "../../lib/observable";
import * as Device from "expo-device";

// undefined = belum pernah dibaca, null = tidak tersedia
let cached: string | null | undefined;

// ID hardware hanya tersedia di Android (Android ID); di platform lain null.
// Hasilnya di-cache karena nilainya tidak berubah selama app berjalan.
export function getHwId(): string | null {
  if (cached !== undefined) return cached;
  try {
    cached =
      Platform.OS === "android" ? Application.getAndroidId() || null : null;
  } catch {
    cached = null;
  }
  return cached;
}

export const deviceBlocked = new Observable<boolean>(false);
export const deviceBlockReason = new Observable<string | null>(null);

// Alasan diisi dulu sebelum flag blokir, supaya UI yang bereaksi pada
// `deviceBlocked` sudah bisa langsung menampilkan alasannya
export function markBlocked(reason?: string | null): void {
  deviceBlockReason.value = reason ?? null;
  deviceBlocked.value = true;
}

// Header identitas perangkat untuk setiap request; kosong jika ID tidak ada
export function deviceHeaders(): Record<string, string> {
  const id = getHwId();
  return id ? { "X-Device-Id": id } : {};
}

export function clearBlocked(): void {
  deviceBlockReason.value = null;
  deviceBlocked.value = false;
}

// Nama yang ditampilkan di sisi viewer; urutan prioritas: nama perangkat > model > "Scanner"
export function getDeviceLabel(): string {
  const name = Device.deviceName?.trim();
  const model = Device.modelName?.trim();
  return name || model || "Scanner";
}
