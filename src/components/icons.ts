/*
 * Hanya berisi tipe `IconName`: daftar nama ikon yang valid di MaterialIcons.
 * Dipakai komponen agar nama ikon yang salah ketik langsung error saat compile.
 * Pakai `import type` supaya tidak ikut masuk ke bundle.
 */
import type { MaterialIcons } from "@expo/vector-icons";
import type { ComponentProps } from "react";

export type IconName = ComponentProps<typeof MaterialIcons>["name"];
