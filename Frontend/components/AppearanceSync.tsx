"use client";
import { useEffect } from "react";
import { applyAppearance, readAppearance, subscribeAppearance } from "@/lib/appearance";
export default function AppearanceSync() {
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => applyAppearance(readAppearance());
    update();
    const unsubscribe = subscribeAppearance(update);
    media.addEventListener("change", update);
    return () => { unsubscribe(); media.removeEventListener("change", update); };
  }, []);
  return null;
}
