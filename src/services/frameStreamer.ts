/*
 * Hook yang menyiarkan frame kamera ke server lewat socket.io (namespace
 * "/stream") agar bisa ditonton secara live oleh viewer di dashboard.
 * Frame hanya dikirim ketika ada viewer yang menonton, supaya tidak
 * membuang baterai dan data saat tidak ada yang melihat.
 */
import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import { Config } from "../config";
import { appVersion } from "../net";
import {
  getHwId,
  markBlocked,
  deviceBlocked,
  getDeviceLabel,
} from "./utils/deviceEntity";

type Options = {
  label?: string;
  enabled: boolean;
  // Fungsi pengambil satu frame (mis. foto/snapshot kamera); null jika gagal
  capture: () => Promise<ArrayBuffer | null>;
  intervalMs?: number;
};

// ID acak per sesi, sebagai pengenal stream ini di server
const makeId = () =>
  `s${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;

export function frameStreamer({
  label = getDeviceLabel(),
  enabled,
  capture,
  intervalMs = 66, // ± 15 frame per detik
}: Options) {
  const [deviceId] = useState(makeId);
  const [viewers, setViewers] = useState(0);
  const [status, setStatus] = useState<
    "idle" | "connecting" | "online" | "error" | "blocked"
  >("idle");
  const socketRef = useRef<Socket | null>(null);
  // Ref menjaga `capture` selalu versi terbaru tanpa membuat loop pengiriman
  // dimulai ulang setiap komponen re-render
  const captureRef = useRef(capture);
  const [retry, setRetry] = useState(0);

  captureRef.current = capture;

  const hasViewers = viewers > 0;

  // Efek 1: mengelola koneksi socket
  useEffect(() => {
    if (!enabled) return;
    // Menyimpan ID viewer yang aktif; jumlahnya = nilai `viewers`
    const ids = new Set<string>();
    setStatus("connecting");

    const socket = io(`${Config.baseUrl}/stream`, {
      transports: ["websocket"],
      auth: {
        scannerKey: Config.scannerKey,
        appVersion: appVersion(),
        deviceId,
        label,
        hwId: getHwId(),
      },
    });
    socketRef.current = socket;

    socket.on("connect", () => setStatus("online"));
    // Perangkat diblokir: matikan reconnect otomatis agar tidak terus mengetuk server
    socket.on("blocked", (p?: { reason?: string | null }) => {
      markBlocked(p?.reason);
      setStatus("blocked");
      socket.io.opts.reconnection = false;
      socket.disconnect();
    });
    socket.on("viewer-joined", ({ viewerId }) => {
      ids.add(viewerId);
      setViewers(ids.size);
    });
    socket.on("viewer-left", ({ viewerId }) => {
      ids.delete(viewerId);
      setViewers(ids.size);
    });
    // Saat putus, daftar viewer dikosongkan; server akan mengirim viewer-joined lagi setelah tersambung
    socket.on("disconnect", (reason) => {
      console.log("[stream] disconnect:", reason);
      ids.clear();
      setViewers(0);
      setStatus("connecting");
    });
    socket.on("connect_error", (e) => {
      console.log("[stream] connect_error:", e.message);
      setStatus("error");
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
      setViewers(0);
      setStatus("idle");
    };
    // `retry` ada di dependency untuk memaksa koneksi dibuat ulang setelah blokir dicabut
  }, [enabled, deviceId, label, retry]);

  // Efek 2: loop pengambilan & pengiriman frame, hanya saat ada viewer
  useEffect(() => {
    if (!enabled || !hasViewers) return;
    let stop = false;
    let sent = 0;
    let lastLog = Date.now();
    // Backpressure: frame baru tidak dikirim sebelum frame sebelumnya di-ack
    // server, sehingga antrean tidak menumpuk di koneksi yang lambat
    let inFlight = false;

    (async () => {
      while (!stop) {
        const started = Date.now();
        let failed = false;
        try {
          const frame = await captureRef.current();
          const socket = socketRef.current;
          if (frame && socket?.connected && !inFlight) {
            inFlight = true;
            // Callback ack (juga terpanggil saat timeout 1 dtk) membuka slot untuk frame berikutnya
            socket.timeout(1000).emit("frame", new Uint8Array(frame), () => {
              inFlight = false;
            });
            sent++;
          }
        } catch {
          failed = true;
        }

        if (Date.now() - lastLog >= 2000) {
          sent = 0;
          lastLog = Date.now();
        }

        // Menjaga ritme tetap ~intervalMs dengan mengurangi waktu yang sudah
        // terpakai untuk capture; setelah error, jeda lebih panjang (500 ms)
        const wait = (failed ? 500 : intervalMs) - (Date.now() - started);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
    })();

    return () => {
      stop = true;
    };
  }, [enabled, hasViewers, intervalMs]);

  // Efek 3: begitu blokir dicabut, naikkan `retry` agar efek 1 menyambung ulang
  useEffect(
    () =>
      deviceBlocked.subscribe(() => {
        if (!deviceBlocked.value) setRetry((n) => n + 1);
      }),
    [],
  );

  return { deviceId, viewers, status };
}
