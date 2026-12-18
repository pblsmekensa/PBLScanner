import { Platform } from "react-native";
import * as Application from "expo-application";
import { Observable } from "../../lib/observable";
import * as Device from "expo-device";

let cached: string | null | undefined;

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

export function markBlocked(reason?: string | null): void {
  deviceBlockReason.value = reason ?? null;
  deviceBlocked.value = true;
}

export function deviceHeaders(): Record<string, string> {
  const id = getHwId();
  return id ? { "X-Device-Id": id } : {};
}

export function clearBlocked(): void {
  deviceBlockReason.value = null;
  deviceBlocked.value = false;
}

export function getDeviceLabel(): string {
  const name = Device.deviceName?.trim();
  const model = Device.modelName?.trim();
  return name || model || "Scanner";
}
