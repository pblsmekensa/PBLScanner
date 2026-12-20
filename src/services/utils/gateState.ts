/*
 * "Gerbang" aplikasi: menggabungkan semua kondisi yang bisa menghalangi
 * penggunaan scanner (diblokir, offline, perlu update, scanner nonaktif)
 * menjadi satu hasil, supaya UI cukup bertanya "gerbang terbuka atau tidak?".
 */
import { useSyncExternalStore } from "react";

import { connectivity } from "../connectivity";
import { scannerStatus } from "../scannerStatus";
import { versionService } from "../version";
import { deviceBlocked } from "./deviceEntity";

export type GateBlock = "blocked" | "offline" | "update" | "inactive";

// Urutan pengecekan = urutan prioritas: kondisi di atas menutupi yang di bawahnya
export function getBlocker(): GateBlock | null {
  if (deviceBlocked.value) return "blocked";
  if (!connectivity.online.value) return "offline";
  if (versionService.update.value !== null) return "update";
  if (!scannerStatus.active.value) return "inactive";
  return null;
}

// Terbuka hanya jika tidak ada penghalang DAN status scanner sudah diketahui
// dari server (menghindari kilasan layar sebelum status pertama datang)
export const isGateOpen = (): boolean =>
  getBlocker() === null && scannerStatus.known.value;

// Semua sumber data yang memengaruhi hasil gerbang
const sources: { subscribe: (l: () => void) => () => void }[] = [
  deviceBlocked,
  connectivity.online,
  versionService.update,
  scannerStatus.active,
  scannerStatus.known,
];

function subscribe(listener: () => void): () => void {
  const offs = sources.map((s) => s.subscribe(listener));
  return () => offs.forEach((off) => off());
}

/*
 * useSyncExternalStore membandingkan snapshot dengan Object.is, jadi snapshot
 * harus berupa nilai primitif. Objek baru di tiap panggilan akan memicu loop
 * render tak berujung. Karena itu hasilnya dipadatkan menjadi string
 * "blocker|known" lalu dipecah lagi di useGate.
 */
const snapshot = (): string =>
  `${getBlocker() ?? "none"}|${scannerStatus.known.value}`;

export function useGate(): {
  blocker: GateBlock | null;
  known: boolean;
  open: boolean;
} {
  const s = useSyncExternalStore(subscribe, snapshot);
  const [b, k] = s.split("|");
  return {
    blocker: b === "none" ? null : (b as GateBlock),
    known: k === "true",
    open: b === "none" && k === "true",
  };
}
