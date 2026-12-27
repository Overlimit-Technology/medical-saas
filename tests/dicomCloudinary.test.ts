import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

process.env.CLOUDINARY_CLOUD_NAME = "nube-de-prueba";
process.env.CLOUDINARY_API_KEY = "123";
process.env.CLOUDINARY_API_SECRET = "secreto-de-prueba";

const KEY = "clinics/c1/patients/p1/studies/aaaaaaaaaaaaaaaaaaaaaaaa/bbbbbbbbbbbbbbbbbbbbbbbb/cccccccccccccccccccccccc";

/** Cloudinary simulado: como el real, guarda los `raw` con la extensión del nombre subido y responde 404 si no calza. */
const storedAs = (publicId: string, filename: string) => `${publicId}${filename.slice(filename.lastIndexOf("."))}`;

test("una instancia DICOM se lee con el mismo nombre con que Cloudinary la guardó", async () => {
  const { dicomDownloadUrl, signDicomUpload } = await import("../src/lib/cloudinary");
  const upload = readFileSync("src/presentation/pacientes/imaging/dicom/dicomUpload.ts", "utf8");
  const filename = /form\.append\("file", blob, "([^"]+)"\)/.exec(upload)?.[1];
  assert.ok(filename, "la subida manda un nombre de archivo");
  const saved = storedAs(signDicomUpload(KEY).fields.public_id, filename);
  const url = new URL(dicomDownloadUrl(KEY));
  assert.equal(url.searchParams.get("public_id"), saved);
  assert.match(url.pathname, /\/raw\/download$/);
  assert.equal(url.searchParams.get("type"), "authenticated");
});

test("borrar una instancia DICOM apunta al archivo guardado", async () => {
  const { v2 } = await import("cloudinary");
  const { deleteDicomAsset } = await import("../src/lib/cloudinary");
  let asked = "";
  const original = v2.uploader.destroy;
  v2.uploader.destroy = (async (id: string) => ((asked = id), { result: "ok" })) as unknown as typeof original;
  try {
    await deleteDicomAsset(KEY);
  } finally {
    v2.uploader.destroy = original;
  }
  assert.equal(asked, `${KEY}.dcm`);
});
