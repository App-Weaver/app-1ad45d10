import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Klondike Solitaire",
    short_name: "Solitaire",
    description: "Classic Klondike solitaire with draw-1 and draw-3 modes. Works offline.",
    start_url: "/play",
    scope: "/",
    display: "standalone",
    background_color: "#0b3f29",
    theme_color: "#0b3f29",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
