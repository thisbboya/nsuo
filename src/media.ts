// Uploaded files can give away where and who the reporter is. Photos are re-drawn in the
// browser before upload (that drops EXIF, GPS included). Here we check what came in and
// blank location tags inside videos.

export const MAX_BYTES = 24 * 1024 * 1024;

export function sniff(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/quicktime" | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "image/webp";
  if (ascii(b, 4, 4) === "ftyp") return ascii(b, 8, 2) === "qt" ? "video/quicktime" : "video/mp4";
  return null;
}

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

/** JPEGs should arrive already clean; if one still has an EXIF block (APP1), refuse it. */
export function jpegHasExif(b: Uint8Array): boolean {
  let i = 2;
  while (i + 4 < b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xda) break; // image data starts
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xe1) return true;
    i += 2 + len;
  }
  return false;
}

/**
 * Phones write the recording location into MP4/MOV files as a "©xyz" string
 * (e.g. "+05.6116-001.5497/") and sometimes a "loci" box. We overwrite both with
 * zeros in place, so the file still plays but the location is gone.
 */
export function scrubVideo(b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i + 8 < b.length; i++) {
    const isXyz = b[i] === 0xa9 && b[i + 1] === 0x78 && b[i + 2] === 0x79 && b[i + 3] === 0x7a; // ©xyz
    const isLoci = b[i] === 0x6c && b[i + 1] === 0x6f && b[i + 2] === 0x63 && b[i + 3] === 0x69; // loci
    if (!isXyz && !isLoci) continue;
    const size = (b[i - 4] << 24 | b[i - 3] << 16 | b[i - 2] << 8 | b[i - 1]) >>> 0;
    const end = size >= 8 && size < 4096 ? i - 4 + size : Math.min(i + 64, b.length);
    b.fill(0, i + 4, Math.min(end, b.length));
    n++;
  }
  // Apple also keeps location in "com.apple.quicktime.location.ISO6709" metadata values.
  const key = new TextEncoder().encode("location.ISO6709");
  for (let i = 0; i + key.length < b.length; i++) {
    let hit = true;
    for (let j = 0; j < key.length; j++) if (b[i + j] !== key[j]) { hit = false; break; }
    if (!hit) continue;
    // the value sits later in the 'ilst' box; zero any ISO 6709 looking string ahead
    for (let k = i; k < Math.min(i + 4096, b.length - 1); k++) {
      if ((b[k] === 0x2b || b[k] === 0x2d) && b[k + 1] >= 0x30 && b[k + 1] <= 0x39) {
        let e = k; while (e < b.length && e < k + 40 && b[e] !== 0x2f && b[e] !== 0) e++;
        if (e - k > 10) { b.fill(0x30, k, e); n++; }
      }
    }
  }
  return n;
}
