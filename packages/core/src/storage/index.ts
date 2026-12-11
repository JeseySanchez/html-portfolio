/**
 * File storage behind a small interface (ARCHITECTURE §3: Supabase Storage now, S3 possible later).
 * Paths are `<user_id>/<object_id>`; the bucket is private, so the browser only ever sees short-lived
 * signed URLs that the server issues after checking ownership. Server and worker only.
 */
export interface BlobStore {
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** The object's bytes, or null if there is none. */
  get(path: string): Promise<Uint8Array | null>;
  /** The object's size in bytes, or null if there is none. */
  size(path: string): Promise<number | null>;
  remove(paths: string[]): Promise<void>;
  /** Removes every object whose path starts with `<prefix>/`. */
  removeFolder(prefix: string): Promise<void>;
  /** A URL the browser can PUT the file to, once, within about two hours. */
  createUploadUrl(path: string): Promise<string>;
  /** A URL that downloads the object as `fileName`, valid for `expiresInSeconds`. */
  createDownloadUrl(path: string, fileName: string, expiresInSeconds: number): Promise<string>;
}

export class StorageError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'StorageError';
  }
}

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

/** Supabase Storage over its REST API, authenticated with the service role key. */
export class SupabaseBlobStore implements BlobStore {
  private readonly base: string;

  constructor(
    private readonly opts: { url: string; serviceKey: string; bucket: string; fetch?: typeof fetch; publicUrl?: string },
  ) {
    this.base = `${opts.url.replace(/\/+$/, '')}/storage/v1`;
  }

  private async call(method: string, route: string, init: { body?: Blob | string; json?: unknown; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.opts.serviceKey}`,
      apikey: this.opts.serviceKey,
      ...init.headers,
    };
    let body: Blob | string | undefined = init.body;
    if (init.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(init.json);
    }
    return (this.opts.fetch ?? fetch)(`${this.base}${route}`, { method, headers, body });
  }

  private async fail(res: Response, what: string): Promise<never> {
    const detail = await res.text().catch(() => '');
    throw new StorageError(`${what} failed (${res.status}): ${detail.slice(0, 200)}`, res.status);
  }

  private object(path: string) {
    return `/object/${this.opts.bucket}/${encodePath(path)}`;
  }

  async put(path: string, bytes: Uint8Array, contentType: string) {
    const res = await this.call('POST', this.object(path), {
      body: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: contentType }),
      headers: { 'content-type': contentType, 'x-upsert': 'true' },
    });
    if (!res.ok) await this.fail(res, 'upload');
  }

  async get(path: string) {
    const res = await this.call('GET', this.object(path));
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) await this.fail(res, 'download');
    return new Uint8Array(await res.arrayBuffer());
  }

  async size(path: string) {
    const res = await this.call('GET', `/object/info/${this.opts.bucket}/${encodePath(path)}`);
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) await this.fail(res, 'info');
    const info = (await res.json()) as { size?: number; metadata?: { size?: number } };
    const size = info.size ?? info.metadata?.size;
    return typeof size === 'number' ? size : null;
  }

  async remove(paths: string[]) {
    for (let i = 0; i < paths.length; i += 500) {
      const res = await this.call('DELETE', `/object/${this.opts.bucket}`, { json: { prefixes: paths.slice(i, i + 500) } });
      if (!res.ok) await this.fail(res, 'delete');
    }
  }

  async removeFolder(prefix: string) {
    for (;;) {
      const res = await this.call('POST', `/object/list/${this.opts.bucket}`, { json: { prefix, limit: 500, offset: 0 } });
      if (!res.ok) await this.fail(res, 'list');
      const items = ((await res.json()) as { name: string; id: string | null }[]).filter((item) => item.id);
      if (items.length === 0) return;
      await this.remove(items.map((item) => `${prefix}/${item.name}`));
      if (items.length < 500) return;
    }
  }

  async createUploadUrl(path: string) {
    const res = await this.call('POST', `/object/upload/sign/${this.opts.bucket}/${encodePath(path)}`, { headers: { 'x-upsert': 'true' } });
    if (!res.ok) await this.fail(res, 'sign upload');
    const { url } = (await res.json()) as { url: string };
    return `${this.publicBase()}${url}`;
  }

  async createDownloadUrl(path: string, fileName: string, expiresInSeconds: number) {
    const res = await this.call('POST', `/object/sign/${this.opts.bucket}/${encodePath(path)}`, { json: { expiresIn: expiresInSeconds } });
    if (!res.ok) await this.fail(res, 'sign download');
    const { signedURL } = (await res.json()) as { signedURL: string };
    const separator = signedURL.includes('?') ? '&' : '?';
    return `${this.publicBase()}${signedURL}${separator}download=${encodeURIComponent(fileName)}`;
  }

  /** The browser may reach Storage at a different address than the server (e.g. in Docker). */
  private publicBase() {
    return this.opts.publicUrl ? `${this.opts.publicUrl.replace(/\/+$/, '')}/storage/v1` : this.base;
  }
}

/** In-memory store for tests. Upload URLs are `memory://` placeholders; tests call `put` instead. */
export class MemoryBlobStore implements BlobStore {
  readonly objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  failRemovals = false;

  async put(path: string, bytes: Uint8Array, contentType: string) {
    this.objects.set(path, { bytes: new Uint8Array(bytes), contentType });
  }
  async get(path: string) {
    return this.objects.get(path)?.bytes ?? null;
  }
  async size(path: string) {
    return this.objects.get(path)?.bytes.byteLength ?? null;
  }
  async remove(paths: string[]) {
    if (this.failRemovals) throw new StorageError('removal failed (test)');
    for (const path of paths) this.objects.delete(path);
  }
  async removeFolder(prefix: string) {
    if (this.failRemovals) throw new StorageError('removal failed (test)');
    for (const path of [...this.objects.keys()]) if (path.startsWith(`${prefix}/`)) this.objects.delete(path);
  }
  async createUploadUrl(path: string) {
    return `memory://upload/${path}`;
  }
  async createDownloadUrl(path: string, fileName: string, expiresInSeconds: number) {
    return `memory://download/${path}?name=${encodeURIComponent(fileName)}&expires=${expiresInSeconds}`;
  }
}
