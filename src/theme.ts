/*
 * Pusat warna aplikasi (tema gelap) beserta dua helper warna.
 * Dipisah ke satu file supaya semua komponen memakai palet yang sama
 * dan perubahan warna cukup dilakukan di sini.
 */
export const AppTheme = {
  bg: "#0F1115",
  surface: "#181B22",
  surfaceHigh: "#232834",
  outline: "#2A2F3A",
  primary: "#3B82F6",
  text: "#E6E8EE",
  textMuted: "#A3A9B8",

  success: "#22C55E",
  warning: "#F59E0B",
  danger: "#EF4444",
  neutral: "#94A3B8",
} as const;

/*
 * Menambahkan transparansi ke warna hex "#RRGGBB" -> "#RRGGBBAA".
 * Perhatian: `alpha` berskala 0–255 (bukan 0–1), karena langsung diubah
 * menjadi dua digit hex.
 */
export const hexA = (hex: string, alpha: number): string =>
  hex + Math.round(alpha).toString(16).padStart(2, "0");

/*
 * Menentukan warna teks (hitam/putih) yang paling terbaca di atas warna latar `hex`.
 * Caranya menghitung luminansi relatif sesuai rumus WCAG: nilai sRGB harus
 * di-linear-kan dulu (cabang 0.03928 / pangkat 2.4), baru dibobot per kanal
 * (mata paling sensitif terhadap hijau, makanya bobot G terbesar).
 */
export function onColorFor(hex: string): string {
  // Ambil R, G, B dari posisi 1, 3, 5 (melewati karakter "#"), skala 0–1
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) =>
      v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4),
    );
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Latar terang -> teks hitam, latar gelap -> teks putih
  return (lum + 0.05) ** 2 > 0.15 ? "#000000" : "#FFFFFF";
}
