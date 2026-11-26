"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Legacy route. The water body monitor now lives inside Perigee, as Perigee itself has it:
 * a tailings folder carries its Pond (Ponding on the Map, Pond in Analysis, Pond details,
 * water body reports). Kept as a redirect so existing links and bookmarks still land.
 */
export default function Page() {
  const router = useRouter();
  const { client } = useParams();

  useEffect(() => {
    router.replace(`/tools/${client}/Perigee`);
  }, [router, client]);

  return null;
}
