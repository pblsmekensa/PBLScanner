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
  capture: () => Promise<ArrayBuffer | null>;
  intervalMs?: number;
};

const makeId = () =>
  `s${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;

export function frameStreamer({
  label = getDeviceLabel(),
  enabled,
  capture,
  intervalMs = 66,
}: Options) {
  const [deviceId] = useState(makeId);
  const [viewers, setViewers] = useState(0);
  const [status, setStatus] = useState<
    "idle" | "connecting" | "online" | "error" | "blocked"
  >("idle");
  const socketRef = useRef<Socket | null>(null);
  const captureRef = useRef(capture);
  const [retry, setRetry] = useState(0);

  captureRef.current = capture;

  const hasViewers = viewers > 0;

  useEffect(() => {
    if (!enabled) return;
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
  }, [enabled, deviceId, label, retry]);

  useEffect(() => {
    if (!enabled || !hasViewers) return;
    let stop = false;
    let sent = 0;
    let lastLog = Date.now();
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

        const wait = (failed ? 500 : intervalMs) - (Date.now() - started);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
    })();

    return () => {
      stop = true;
    };
  }, [enabled, hasViewers, intervalMs]);

  useEffect(
    () =>
      deviceBlocked.subscribe(() => {
        if (!deviceBlocked.value) setRetry((n) => n + 1);
      }),
    [],
  );

  return { deviceId, viewers, status };
}
