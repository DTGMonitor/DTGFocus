"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Legacy route. InSAR (deformation and water body) is Perigee now; see
 * app/tools/[client]/Perigee. Kept as a redirect so existing links still land.
 */
export default function Page() {
  const router = useRouter();
  const { client } = useParams();

  useEffect(() => {
    router.replace(`/tools/${client}/Perigee`);
  }, [router, client]);

  return null;
}
