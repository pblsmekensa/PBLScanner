/*
 * Wadah nilai reaktif yang sangat sederhana: nilai disimpan di luar React
 * sehingga bisa dipakai oleh service (non-komponen), dan komponen bisa
 * "berlangganan" lewat hook `useObservable`.
 */
import { useSyncExternalStore } from "react";

export class Observable<T> {
  private listeners = new Set<() => void>();
  private _value: T;

  constructor(initial: T) {
    this._value = initial;
  }

  get value(): T {
    return this._value;
  }

  set value(next: T) {
    // Object.is mencegah notifikasi percuma jika nilainya tidak berubah
    if (Object.is(next, this._value)) return;
    this._value = next;
    this.listeners.forEach((l) => l());
  }

  // Disimpan sebagai arrow function agar `this` tetap benar saat
  // dioper langsung ke useSyncExternalStore
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): T => this._value;
}

// Hook agar komponen re-render otomatis saat nilai Observable berubah
export function useObservable<T>(o: Observable<T>): T {
  return useSyncExternalStore(o.subscribe, o.getSnapshot);
}
