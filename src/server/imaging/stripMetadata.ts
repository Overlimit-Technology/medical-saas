/**
 * PA14 · Quita los metadatos de las fotos antes de guardarlas (EXIF con la ubicación GPS, la cámara y la fecha;
 * XMP; comentarios). Sin dependencias: recorre los segmentos/bloques del formato y conserva solo lo necesario
 * para mostrar la imagen. Si el archivo no se puede recorrer, se devuelve tal cual (la validación de tipo ya pasó).
 *
 * - JPEG: elimina APP1 (EXIF/XMP), APP13 (IPTC/Photoshop) y COM. Conserva APP0 (JFIF), APP2 (perfil ICC),
 *   APP14 (Adobe, colores) y todo lo demás.
 * - PNG: elimina eXIf, tEXt, zTXt, iTXt y tIME.
 * - WebP: elimina los bloques EXIF y XMP y apaga sus marcas en VP8X.
 */

export type StripResult = { buffer: Buffer; removed: boolean };

function stripJpeg(buf: Buffer): StripResult {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return { buffer: buf, removed: false };
  const parts: Buffer[] = [buf.subarray(0, 2)];
  let i = 2;
  let removed = false;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return { buffer: buf, removed: false };
    const marker = buf[i + 1];
    // Relleno 0xFF repetido.
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    // SOS: desde aquí vienen los datos de la imagen hasta el final; se copian completos.
    if (marker === 0xda) {
      parts.push(buf.subarray(i));
      return { buffer: Buffer.concat(parts), removed };
    }
    // Marcadores sin largo (RSTn, TEM, SOI/EOI).
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xd8 || marker === 0xd9) {
      parts.push(buf.subarray(i, i + 2));
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return { buffer: buf, removed: false };
    const drop = marker === 0xe1 || marker === 0xed || marker === 0xfe;
    if (drop) removed = true;
    else parts.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return { buffer: buf, removed: false };
}

const PNG_DROP = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);

function stripPng(buf: Buffer): StripResult {
  if (buf.length < 8) return { buffer: buf, removed: false };
  const parts: Buffer[] = [buf.subarray(0, 8)];
  let i = 8;
  let removed = false;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString("latin1", i + 4, i + 8);
    const end = i + 12 + len;
    if (end > buf.length) return { buffer: buf, removed: false };
    if (PNG_DROP.has(type)) removed = true;
    else parts.push(buf.subarray(i, end));
    i = end;
    if (type === "IEND") break;
  }
  return { buffer: removed ? Buffer.concat(parts) : buf, removed };
}

function stripWebp(buf: Buffer): StripResult {
  if (buf.length < 20 || buf.toString("latin1", 0, 4) !== "RIFF" || buf.toString("latin1", 8, 12) !== "WEBP") return { buffer: buf, removed: false };
  const chunks: Buffer[] = [];
  let i = 12;
  let removed = false;
  while (i + 8 <= buf.length) {
    const type = buf.toString("latin1", i, i + 4);
    const len = buf.readUInt32LE(i + 4);
    const end = i + 8 + len + (len % 2);
    if (i + 8 + len > buf.length) return { buffer: buf, removed: false };
    if (type === "EXIF" || type === "XMP ") removed = true;
    else {
      const chunk = Buffer.from(buf.subarray(i, Math.min(end, buf.length)));
      // VP8X: bit 3 = EXIF, bit 2 = XMP. Se apagan si se quitaron esos bloques.
      if (type === "VP8X" && chunk.length > 8) chunk[8] &= ~(0x08 | 0x04);
      chunks.push(chunk);
    }
    i = end;
  }
  if (!removed) return { buffer: buf, removed: false };
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "latin1");
  header.writeUInt32LE(4 + body.length, 4);
  header.write("WEBP", 8, "latin1");
  return { buffer: Buffer.concat([header, body]), removed: true };
}

export function stripImageMetadata(buf: Buffer, mime: string): StripResult {
  try {
    if (mime === "image/jpeg") return stripJpeg(buf);
    if (mime === "image/png") return stripPng(buf);
    if (mime === "image/webp") return stripWebp(buf);
  } catch {
    // Un archivo raro no impide subirlo: se guarda como vino.
  }
  return { buffer: buf, removed: false };
}

/** ¿El JPEG trae un bloque EXIF? (para las pruebas y el registro). */
export function hasExif(buf: Buffer) {
  return buf.includes(Buffer.from("Exif\0\0", "latin1"));
}
