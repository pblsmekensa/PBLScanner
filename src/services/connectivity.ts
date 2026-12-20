/*
 * Menentukan apakah aplikasi benar-benar bisa menjangkau server.
 * Status "terhubung ke Wi-Fi/seluler" dari NetInfo saja tidak cukup (bisa
 * terhubung tapi tanpa internet), jadi ditambah probe langsung ke server.
 * Service lain melapor lewat reportSuccess/reportFailure untuk mempercepat deteksi.
 */
import NetInfo from "@react-native-community/netinfo";
import { AppState, type AppStateStatus } from "react-native";

import { Config } from "../config";
import { Observable } from "../lib/observable";
import { fetchWithTimeout } from "../net";

const INTERVAL_MS = 15_000;
const PROBE_TIMEOUT_MS = 4_000;
// Mode biasa butuh 2 kegagalan beruntun sebelum dianggap offline, agar tidak
// "berkedip" hanya karena satu request yang kebetulan gagal
const FAILURES_BEFORE_OFFLINE = 2;

// force: abaikan "baru saja berhasil"; strict: langsung offline & coba ulang sekali
type CheckOptions = { force?: boolean; strict?: boolean };

class ConnectivityService {
  // Default true (optimistis) agar app tidak menampilkan "offline" saat baru dibuka
  readonly online = new Observable<boolean>(true);
  readonly checking = new Observable<boolean>(false);

  private started = false;
  private fails = 0;
  private lastOk = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running: Promise<void> | null = null;

  // Jika baru saja ada request sukses, probe tidak perlu dilakukan lagi
  private get recentlyOk(): boolean {
    return Date.now() - this.lastOk < INTERVAL_MS;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    AppState.addEventListener("change", this.onAppState);
    // Setiap perubahan jaringan (ganti Wi-Fi, dsb.) langsung diverifikasi
    NetInfo.addEventListener(() => {
      void this.check({ force: true });
    });
    this.startTimer();
    void this.check({ force: true, strict: true });
  }

  private startTimer(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.check(), INTERVAL_MS);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // Hemat baterai/data: polling dihentikan saat app di background
  private onAppState = (state: AppStateStatus): void => {
    if (state === "active") {
      this.startTimer();
      void this.check({ force: true });
    } else if (state === "background") {
      this.stopTimer();
    }
  };

  // Dipanggil service lain saat request mereka berhasil -> bukti nyata sedang online
  reportSuccess(): void {
    this.lastOk = Date.now();
    this.fails = 0;
    if (!this.online.value) this.online.value = true;
  }

  // Dipanggil saat request gagal -> verifikasi cepat dengan mode ketat
  reportFailure(): void {
    void this.check({ force: true, strict: true });
  }

  async ensureOnline(): Promise<boolean> {
    await this.check({ force: true, strict: true });
    return this.online.value;
  }

  /*
   * Hanya satu pengecekan berjalan pada satu waktu. Jika ada yang sedang
   * berjalan, pemanggil biasa ikut menunggu hasilnya; pemanggil `strict`
   * menunggu lalu memeriksa ulang, karena hasil yang berjalan bisa saja
   * dari kondisi non-strict yang kurang teliti.
   */
  check = (opts: CheckOptions = {}): Promise<void> => {
    const { force = false, strict = false } = opts;
    if (this.running) {
      return strict
        ? this.running.then(() => this.check({ force: true, strict: true }))
        : this.running;
    }
    const p = this.doCheck(force, strict).finally(() => {
      this.running = null;
    });
    this.running = p;
    return p;
  };

  private async doCheck(force: boolean, strict: boolean): Promise<void> {
    this.checking.value = true;
    try {
      // Tahap 1: cek murah. Jika perangkat sendiri tidak terhubung, tidak perlu probe
      const net = await NetInfo.fetch();
      if (net.isConnected === false) {
        this.fails = FAILURES_BEFORE_OFFLINE;
        this.online.value = false;
        return;
      }
      // Lewati probe jika masih online dan baru saja ada request sukses
      if (!force && this.online.value && this.recentlyOk) return;

      // Tahap 2: probe langsung ke server (strict: beri satu kesempatan ulang)
      let ok = await this.reachable();
      if (!ok && strict) ok = await this.reachable();

      if (ok) {
        this.reportSuccess();
      } else {
        this.fails++;
        if (strict || this.fails >= FAILURES_BEFORE_OFFLINE) {
          this.online.value = false;
        }
      }
    } catch {
    } finally {
      this.checking.value = false;
    }
  }

  // Server dianggap terjangkau selama merespons dan bukan error 5xx
  // (4xx tetap berarti server hidup)
  private async reachable(): Promise<boolean> {
    try {
      const res = await fetchWithTimeout(
        `${Config.baseUrl}/`,
        {},
        PROBE_TIMEOUT_MS,
      );
      return res.status < 500;
    } catch {
      return false;
    }
  }
}

export const connectivity = new ConnectivityService();
