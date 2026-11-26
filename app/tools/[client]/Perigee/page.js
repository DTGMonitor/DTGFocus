"use client";
import dynamic from "next/dynamic";

// Perigee (InSAR deformation). The map uses maplibre, which needs the browser.
const PerigeeApp = dynamic(() => import("@/components/Perigee/PerigeeApp"), { ssr: false });

export default function Page() {
  return <PerigeeApp />;
}
