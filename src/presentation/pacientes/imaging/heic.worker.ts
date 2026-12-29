/** Abre una foto HEIC fuera de la pantalla, para que no se congele. Se usa una vez por foto: al cerrarse suelta su memoria. */
import decode from "heic-decode";

self.onmessage = async (e: MessageEvent<Uint8Array>) => {
  const post = self.postMessage.bind(self) as (message: unknown, transfer?: Transferable[]) => void;
  try {
    const { width, height, data } = await decode({ buffer: e.data });
    post({ width, height, data }, [data.buffer as ArrayBuffer]);
  } catch {
    post(null);
  }
};
