/*
 * Mengecek apakah ada versi aplikasi yang lebih baru di server.
 * Info update datang lewat socket (realtime) dan lewat HTTP sebagai cadangan
 * saat socket tidak tersambung. Hasilnya dipakai gerbang untuk memaksa update.
 */
import { AppState } from "react-native";

import { Config } from "../config";
import { Observable } from "../lib/observable";
import { appVersion, fetchWithTimeout } from "../net";
import { connectivity } from "./connectivity";
import { realtime, type AppVersionPayload } from "./realtime";

export type UpdateInfo = {
  latestVersion: string;
  description: string;
  url: string;
};

const TIMEOUT_MS = 6_000;

/*
 * Membandingkan versi per bagian secara numerik ("1.10.0" > "1.9.0"; jika
 * dibandingkan sebagai string hasilnya salah). Bagian setelah "+" (build metadata)
 * diabaikan, "." dan "-" jadi pemisah, bagian non-angka dianggap 0.
 * Bagian yang hilang dianggap 0 sehingga "1.2" sama dengan "1.2.0".
 */
function isNewer(latest: string, current: string): boolean {
  const parse = (v: string) =>
    v
      .split("+")[0]
      .split(/[.-]/g)
      .map((e) => (/^\d+$/.test(e) ? Number(e) : 0));
  const a = parse(latest);
  const b = parse(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

class VersionService {
  // null = tidak ada update; berisi UpdateInfo = ada versi lebih baru
  readonly update = new Observable<UpdateInfo | null>(null);

  private started = false;
  private checking = false;

  start(): void {
    if (this.started) return;
    this.started = true;

    realtime.onAppVersion((info) => this.apply(info));

    // Cek lewat HTTP hanya saat socket mati; kalau socket hidup, server yang mengabari
    AppState.addEventListener("change", (s) => {
      if (s === "active" && !realtime.connected.value) void this.check();
    });
    connectivity.online.subscribe(() => {
      if (connectivity.online.value && !realtime.connected.value) {
        void this.check();
      }
    });
    void this.check();
  }

  check = async (): Promise<void> => {
    if (this.checking) return;
    this.checking = true;
    try {
      const res = await fetchWithTimeout(
        `${Config.baseUrl}/app/version`,
        {},
        TIMEOUT_MS,
      );
      if (res.status !== 200) return;
      const body = await res.json();
      // Server bisa membungkus data di `result` atau langsung di root; dukung keduanya
      const inner = body?.result;
      const data = inner && typeof inner === "object" ? inner : body;
      if (data) this.apply(data as AppVersionPayload);
    } catch (e) {
      console.warn("[Version] error:", e);
    } finally {
      this.checking = false;
    }
  };

  private apply(data: AppVersionPayload): void {
    const current = appVersion();
    const latest = String(data?.latestVersion ?? "").trim();
    console.log(`[Version] current=${current} latest=${latest}`);

    if (!latest || !isNewer(latest, current)) {
      this.update.value = null;
      return;
    }

    const next: UpdateInfo = {
      latestVersion: latest,
      description: String(data?.description ?? ""),
      url: String(data?.url ?? ""),
    };
    // Objek baru selalu dianggap "berubah" oleh Observable, jadi isi dibandingkan
    // manual agar UI tidak re-render tanpa alasan
    const prev = this.update.value;
    const same =
      prev &&
      prev.latestVersion === next.latestVersion &&
      prev.description === next.description &&
      prev.url === next.url;
    if (!same) this.update.value = next;
  }
}

export const versionService = new VersionService();
