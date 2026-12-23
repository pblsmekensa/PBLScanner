/*
 * Menyimpan status "scanner sedang aktif/tidak" yang diatur server.
 * Jalur utamanya realtime (socket). Jika socket putus, otomatis beralih ke
 * polling HTTP berkala (fallback) sampai socket tersambung lagi.
 */
import { Config } from "../config";
import { Observable } from "../lib/observable";
import { appVersion, fetchWithTimeout } from "../net";
import { connectivity } from "./connectivity";
import { realtime } from "./realtime";
import {
  deviceHeaders,
  markBlocked,
  clearBlocked,
  deviceBlocked,
} from "./utils/deviceEntity";

const FALLBACK_INTERVAL_MS = 15_000;
const FALLBACK_MAX_MS = 120_000;
const TIMEOUT_MS = 6_000;

class ScannerStatusService {
  // Default true agar tidak terkunci sebelum status pertama diterima;
  // `known` yang menandai apakah nilai ini sudah benar-benar dari server
  readonly active = new Observable<boolean>(true);
  readonly checking = new Observable<boolean>(false);
  readonly known = new Observable<boolean>(false);

  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private polling = false;
  // Naik setiap loop dihentikan, supaya loop lama tidak menjadwalkan diri lagi
  private run = 0;
  private failures = 0;

  /*
   * Jeda antar polling:
   * - perangkat diblokir -> cek cepat (5 dtk) supaya begitu admin membuka blokir, app segera pulih
   * - normal -> 15 dtk
   * - gagal berturut-turut -> backoff eksponensial (30, 60, 120 dtk), maksimum 120 dtk
   */
  private get delay(): number {
    if (deviceBlocked.value) return 3_000;
    if (this.failures === 0) return FALLBACK_INTERVAL_MS;
    const exp = Math.min(Math.max(this.failures, 1), 4);
    return Math.min(FALLBACK_INTERVAL_MS * 2 ** exp, FALLBACK_MAX_MS);
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    realtime.onScannerStatus((active) => {
      this.failures = 0;
      this.apply(active);
    });

    // Begitu diblokir/menunggu, mulai ulang loop agar langsung memakai jeda cepat
    deviceBlocked.subscribe(() => {
      if (!deviceBlocked.value) return;
      this.stopFallback();
      this.startFallback();
    });

    // Polling hanya jalan saat socket tidak tersambung
    realtime.connected.subscribe(() => {
      if (realtime.connected.value) this.stopFallback();
      else this.startFallback();
    });
    if (!realtime.connected.value) this.startFallback();
  }

  private apply(active: boolean): void {
    if (!this.known.value) this.known.value = true;
    if (active !== this.active.value) {
      this.active.value = active;
    }
  }

  // Guard berlapis agar tidak ada pengecekan ganda atau saat offline
  check = async (): Promise<void> => {
    if (this.checking.value) return;
    if (!connectivity.online.value) return;

    this.checking.value = true;
    try {
      const result = await this.fetchStatus();
      if (result === null) this.failures++;
      else {
        this.failures = 0;
        this.apply(result);
      }
    } finally {
      this.checking.value = false;
    }
  };

  // Mengembalikan null jika gagal/tidak bisa ditentukan, supaya `check` menghitungnya sebagai kegagalan
  private async fetchStatus(): Promise<boolean | null> {
    try {
      const res = await fetchWithTimeout(
        `${Config.baseUrl}/tickets/scannerStatus`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            "X-App-Version": appVersion(),
            "X-Scanner-Key": Config.scannerKey,
            ...deviceHeaders(),
          },
        },
        TIMEOUT_MS,
      );
      // 403 = perangkat diblokir admin
      if (res.status === 403) {
        const body = await res.json().catch(() => null);
        markBlocked(
          String(body?.message ?? "").replace(/^Perangkat ini diblokir(: | oleh admin)/, "") || null,
        );
        return null;
      }
      if (res.status !== 200) return null;
      // Respons 200 berarti blokir sudah dicabut
      if (deviceBlocked.value) clearBlocked();
      connectivity.reportSuccess();
      const data = await res.json();
      // Ketat: hanya `true` yang dianggap aktif; data aneh dianggap tidak aktif
      return data?.result?.isScannerReady === true;
    } catch {
      connectivity.reportFailure();
      return null;
    }
  }

  // Loop dengan setTimeout (bukan setInterval) agar jeda berikutnya bisa
  // dihitung ulang (backoff) setelah tiap pengecekan selesai
  private startFallback(): void {
    if (this.polling) return;
    this.polling = true;
    const run = this.run;
    const tick = async (): Promise<void> => {
      await this.check();
      if (run !== this.run) return;
      this.timer = setTimeout(tick, this.delay);
    };
    void tick();
  }

  private stopFallback(): void {
    this.run++;
    this.polling = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

export const scannerStatus = new ScannerStatusService();
