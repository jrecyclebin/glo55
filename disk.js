// The guest's root image as a read-only unkernel BlockDevice. The image is
// served as gzipped chunks named by content (see make-chunks.mjs): a chunk is
// fetched the first time the guest reads from it and kept in memory, and the
// chunks a boot needs are fetched up front, several at a time.
export async function openChunkedDisk(base, { load = fetchBytes, onProgress = () => {} } = {}) {
  const m = JSON.parse(new TextDecoder().decode(await load(base + "manifest.json")));
  const cache = new Map();
  let fetched = 0, fetchedBytes = 0;
  const zero = new Uint8Array(m.chunkSize);

  function chunk(i) {
    if (m.chunks[i] === null) return zero;
    let p = cache.get(i);
    if (!p) {
      p = load(base + "chunks/" + m.chunks[i] + ".gz").then(async (bytes) => {
        fetched++; fetchedBytes += bytes.length;
        onProgress({ fetched, fetchedBytes, boot: m.boot.length, total: m.chunks.length });
        return isGzip(bytes) ? gunzip(bytes) : bytes;
      });
      p.catch(() => cache.delete(i));
      cache.set(i, p);
    }
    return p;
  }

  // the boot set, in order, a few requests at a time
  const prefetch = (async () => {
    const queue = [...m.boot];
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length) await chunk(queue.shift()).catch(() => {});
    }));
  })();

  return {
    size: m.size,
    readOnly: true,
    manifest: m,
    prefetch,
    async read(off, views) {
      for (const v of views) {
        let done = 0;
        while (done < v.length) {
          const pos = off + done, i = Math.floor(pos / m.chunkSize), at = pos - i * m.chunkSize;
          const n = Math.min(v.length - done, m.chunkSize - at);
          const c = await chunk(i);
          v.set(c.subarray(at, at + n), done);
          done += n;
        }
        off += v.length;
      }
    },
    write() { throw new Error("read-only"); },
  };
}

// The manifest is revalidated on every visit, so a browser holding last
// visit's copy never asks for chunks that a rebuild has since removed;
// chunks are named by content and can be cached freely.
async function fetchBytes(url) {
  const r = await fetch(url, url.endsWith("manifest.json") ? { cache: "no-cache" } : {});
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
const isGzip = (b) => b[0] === 0x1f && b[1] === 0x8b;
async function gunzip(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
