import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { badRequest } from "./http";

const KEY_RE = /^products\/[a-z0-9-]+\/[a-z0-9-]+(?:-thumb)?\.webp$/;

export interface ImageStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

export function assertImageKey(key: string): void {
  if (!KEY_RE.test(key)) throw badRequest("Ungültiger Bildpfad.");
}

/** JPEG, PNG or WebP in, resized WebP out, metadata stripped by re-encoding. */
export async function sanitizeImage(bytes: Uint8Array): Promise<{ large: Buffer; thumb: Buffer }> {
  if (bytes.length > 5 * 1024 * 1024) throw badRequest("Bild höchstens 5 MiB.");
  const image = sharp(bytes, { limitInputPixels: 40_000_000, failOn: "warning" });
  const metadata = await image.metadata();
  if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format) || (metadata.pages ?? 1) > 1) {
    throw badRequest("Bitte ein gültiges JPEG-, PNG- oder WebP-Bild hochladen.");
  }
  const [large, thumb] = await Promise.all([
    image.clone().rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer(),
    image.clone().rotate().resize({ width: 640, height: 480, fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer(),
  ]);
  return { large, thumb };
}

export class DiskImageStore implements ImageStore {
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
    assertImageKey(key);
    const full = path.resolve(this.root, key);
    const base = path.resolve(this.root);
    if (full !== base && !full.startsWith(base + path.sep)) throw badRequest("Ungültiger Bildpfad.");
    return full;
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, bytes);
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      return await readFile(this.resolve(key));
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }
}

export class MemoryImageStore implements ImageStore {
  readonly files = new Map<string, Uint8Array>();

  async put(key: string, bytes: Uint8Array): Promise<void> {
    assertImageKey(key);
    this.files.set(key, bytes);
  }

  async get(key: string): Promise<Uint8Array | null> {
    assertImageKey(key);
    return this.files.get(key) ?? null;
  }

  async delete(key: string): Promise<void> {
    assertImageKey(key);
    this.files.delete(key);
  }
}
