"use client";

import { useEffect, useState } from "react";
import VideoRoom from "@/presentation/settings/team/VideoRoom";

const URL = "/api/profile/videollamada";

/** PA08 · En «Mis datos», cada profesional guarda el enlace de sus videollamadas. */
export default function VideoRoomCard() {
  const [saved, setSaved] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetch(URL, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; videoLink?: string | null }) => alive && j?.ok && setSaved(j.videoLink ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (saved === undefined) return null;
  return <VideoRoom url={URL} method="PUT" saved={saved} mine onSaved={setSaved} />;
}
