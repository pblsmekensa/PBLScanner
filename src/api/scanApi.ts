/*
 * Mengirim kode tiket hasil scan ke server dan menerjemahkan responsnya
 * menjadi `ScanResult` yang sederhana untuk ditampilkan UI. Semua kemungkinan
 * gagal (timeout, offline, diblokir, versi usang, dll.) ditangani di sini
 * sehingga pemanggil tidak perlu try/catch.
 */
import { Config } from "../config";
import { appVersion, fetchWithTimeout, isAbortError } from "../net";
import { connectivity } from "../services/connectivity";
import { deviceHeaders, markBlocked } from "../services/utils/deviceEntity";

export type ScanStatus = "valid" | "alreadyScanned" | "notFound" | "error";

export type ScanResult = {
  status: ScanStatus;
  message: string;
  name?: string;
  kelas?: string;
  scannedAt?: Date;
  final?: boolean;
};

const errorResult = (message: string): ScanResult => ({
  status: "error",
  message,
});

// Type guard: objek biasa (bukan null dan bukan array)
const isObject = (v: unknown): v is Record<string, any> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

// Server bisa mengirim `message` berupa string atau array (mis. error validasi); keduanya disatukan
function messageOf(data: Record<string, any>): string | null {
  const m = data.message;
  if (Array.isArray(m)) return m.join(", ");
  if (typeof m === "string") return m;
  return null;
}

export async function scanTicket(code: string): Promise<ScanResult> {
  try {
    const res = await fetchWithTimeout(
      `${Config.baseUrl}/tickets/scan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-App-Version": appVersion(),
          "X-Scanner-Key": Config.scannerKey,
          ...deviceHeaders(),
        },
        body: JSON.stringify({ code }),
      },
      8_000,
    );

    // Server membalas = jaringan hidup, apa pun status HTTP-nya
    connectivity.reportSuccess();

    // Body dibaca sebagai teks lalu di-parse manual agar respons non-JSON
    // (mis. halaman error dari proxy) tidak melempar exception
    let data: Record<string, any> = {};
    try {
      const parsed = JSON.parse(await res.text());
      if (isObject(parsed)) data = parsed;
    } catch {}

    if (res.status === 401) return errorResult("Kunci scanner tidak valid");
    if (res.status === 426) {
      return errorResult("Versi aplikasi sudah usang. Silakan update.");
    }
    if (res.status === 403) {
      // Memicu gate "blocked" di seluruh aplikasi
      markBlocked(messageOf(data));
      return errorResult("Perangkat ini diblokir oleh admin");
    }

    const result = data.result;
    if (!isObject(result)) {
      return errorResult(
        messageOf(data) ?? `Server bermasalah (${res.status})`,
      );
    }

    const ticket = isObject(result.ticket) ? result.ticket : null;
    const valid = result.valid === true;

    // Tanggal dari server divalidasi; string yang tidak bisa di-parse diabaikan
    let scannedAt: Date | undefined;
    if (result.scannedAt) {
      const d = new Date(String(result.scannedAt));
      if (!Number.isNaN(d.getTime())) scannedAt = d;
    }

    return {
      // valid -> tiket sah; ada data tiket tapi tidak valid -> sudah pernah di-scan;
      // tidak ada data tiket sama sekali -> tidak ditemukan
      status: valid ? "valid" : ticket ? "alreadyScanned" : "notFound",
      message: messageOf(data) ?? "",
      name: ticket?.name != null ? String(ticket.name) : undefined,
      kelas: ticket?.kelas != null ? String(ticket.kelas) : undefined,
      final: result?.final,
      scannedAt,
    };
  } catch (e) {
    // Timeout: request mungkin sudah sampai ke server tapi balasannya tidak kembali,
    // sehingga tiket bisa sudah tercatat. Pesan di bawah memberi tahu petugas cara menyikapinya.
    if (isAbortError(e)) {
      connectivity.reportFailure();
      return errorResult(
        "Server lambat merespons. Scan ulang; jika tiket tercatat " +
          '"baru saja di-scan", berarti tiket tersebut sah.',
      );
    }
    // fetch melempar TypeError saat jaringan gagal (offline, DNS, dll.)
    if (e instanceof TypeError) {
      connectivity.reportFailure();
      return errorResult("Tidak dapat terhubung ke server.");
    }
    return errorResult("Terjadi kesalahan. Coba scan lagi.");
  }
}
