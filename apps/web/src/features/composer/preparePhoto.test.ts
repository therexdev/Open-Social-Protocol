import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { preparePhoto, preparePhotoWithPreview, readPhotoSource } from "./preparePhoto";

const jpeg = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70]);
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
let close: ReturnType<typeof vi.fn>, bitmap: ReturnType<typeof vi.fn>;
let imageUrls: string[], disposeImage: ReturnType<typeof vi.fn>;

beforeEach(() => {
  close = vi.fn();
  bitmap = vi.fn(async () => ({ width: 2600, height: 1800, close }));
  vi.stubGlobal("createImageBitmap", bitmap);
  imageUrls = []; disposeImage = vi.fn();
  vi.stubGlobal("Image", class {
    naturalWidth = 1200; naturalHeight = 900;
    onload: (() => void) | null = null; onerror: (() => void) | null = null;
    set src(url: string) { imageUrls.push(url); queueMicrotask(() => this.onload?.()); }
    removeAttribute = disposeImage;
    decode() { throw new Error("Mobile decode() failure"); }
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function(this: HTMLCanvasElement, callback, type) {
    expect(this.width).toBeLessThanOrEqual(4096);
    expect(this.height).toBeLessThanOrEqual(4096);
    expect(type).toBe("image/jpeg");
    callback(new Blob([jpeg], { type: "image/jpeg" }));
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('preserves small source dimensions and uses a detailed 4K high-quality original for large hosted uploads',async()=>{
  const encodes:{width:number;height:number;quality:number}[]=[];
  vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation(function(this:HTMLCanvasElement,callback,type,quality){encodes.push({width:this.width,height:this.height,quality:Number(quality)});callback(new Blob([jpeg],{type}));});
  bitmap.mockResolvedValueOnce({width:6000,height:4000,close}).mockResolvedValueOnce({width:900,height:600,close});
  await preparePhoto(new File([jpeg],'camera.jpg'),undefined,25*1024*1024);
  await preparePhoto(new File([jpeg],'small.jpg'),undefined,25*1024*1024);
  expect(encodes[0]).toEqual({width:4096,height:2731,quality:.94});expect(encodes[1]).toEqual({width:900,height:600,quality:.94});
});

it('respects the legacy byte budget without falling back to severe JPEG compression',async()=>{
  const encodes:{width:number;quality:number}[]=[];
  vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation(function(this:HTMLCanvasElement,callback,type,quality){encodes.push({width:this.width,quality:Number(quality)});callback(new Blob([new Uint8Array(this.width>1024?400_000:200_000)],{type}));});
  const result=await preparePhoto(new File([jpeg],'bounded.jpg'),undefined,327680-16);
  expect(result.length).toBeLessThanOrEqual(327680-16);expect(encodes.at(-1)!.width).toBe(1024);expect(encodes.every(e=>e.quality>=.82)).toBe(true);
});

describe("mobile photo preparation", () => {
  it.each(["", "application/octet-stream", "image/heic"])("recognizes JPEG bytes despite a file-provider MIME of %s", async type => {
    expect(await preparePhoto(new File([jpeg], "photo", { type }))).toEqual(jpeg);
    expect(bitmap.mock.calls[0]![0].type).toBe("image/jpeg");
    expect(close).toHaveBeenCalledOnce();
  });
  it("uses a data URL and load events when bitmap decoding fails; decode() and blob URLs are unnecessary", async () => {
    bitmap.mockRejectedValue(new Error("Unsupported decoder"));
    expect(await preparePhoto(new File([png], "photo.png", { type: "image/png" }))).toEqual(jpeg);
    expect(imageUrls[0]).toMatch(/^data:image\/png;base64,/);
    expect(disposeImage).toHaveBeenCalledWith("src");
  });
  it("supports browsers without createImageBitmap", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    expect(await preparePhoto(new File([jpeg], "photo.jpg"))).toEqual(jpeg);
    expect(imageUrls).toHaveLength(1);
  });
  it("rejects active content even when it is labeled as a photo", async () => {
    await expect(preparePhoto(new File(["<svg onload='alert(1)'></svg>"], "photo.jpg", { type: "image/jpeg" }))).rejects.toThrow(/SVG/);
    expect(bitmap).not.toHaveBeenCalled();
  });
  it("reports unreadable files separately from unsupported codecs", async () => {
    vi.spyOn(FileReader.prototype, "readAsArrayBuffer").mockImplementation(function(this: FileReader) { this.dispatchEvent(new ProgressEvent("error")); });
    await expect(preparePhoto(new File([jpeg], "photo.jpg"))).rejects.toThrow(/could not read this photo/);
    expect(bitmap).not.toHaveBeenCalled();
  });
  it("reports an actual decoder failure after both decoding routes fail", async () => {
    bitmap.mockRejectedValue(new Error("corrupt"));
    vi.stubGlobal("Image", class {
      onload = null; onerror: (() => void) | null = null;
      set src(_url: string) { queueMicrotask(() => this.onerror?.()); }
      removeAttribute() {}
    });
    await expect(preparePhoto(new File([jpeg], "corrupt.jpg"))).rejects.toThrow(/could not be decoded/);
  });
  it("releases the decoded image on dimension rejection", async () => {
    bitmap.mockResolvedValue({ width: 10000, height: 10000, close });
    await expect(preparePhoto(new File([jpeg], "huge.jpg"))).rejects.toThrow(/dimensions/);
    expect(close).toHaveBeenCalledOnce();
  });
  it("cancels decoding when locked and disposes of a bitmap that arrives later", async () => {
    let finish!: (value: unknown) => void;
    bitmap.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const controller = new AbortController();
    const result = preparePhoto(new File([jpeg], "photo.jpg"), controller.signal);
    const rejected = expect(result).rejects.toThrow(/cancelled/);
    await vi.waitFor(() => expect(bitmap).toHaveBeenCalledOnce());
    controller.abort(); await rejected;
    finish({ width: 1200, height: 900, close });
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(imageUrls).toHaveLength(0);
  });
  it("rejects an empty file and a cancelled selection before decoding", async () => {
    await expect(preparePhoto(new File([], "empty.jpg"))).rejects.toThrow(/could not read/);
    const controller = new AbortController(); controller.abort();
    await expect(preparePhoto(new File([jpeg], "photo.jpg"), controller.signal)).rejects.toThrow(/cancelled/);
    expect(bitmap).not.toHaveBeenCalled();
  });
  it.each([0, 1, 99999])("accepts readable bytes when a document provider reports a stale size of %s", async size => {
    const file = new File([jpeg], "robot.jpg", { type: "image/jpeg" });
    Object.defineProperty(file, "size", { value: size });
    expect(await readPhotoSource(file)).toEqual(jpeg);
  });
  it("reads through a bounded stream when FileReader cannot open the selected file", async () => {
    const file = new File([jpeg], "robot.jpg");
    Object.defineProperty(file, "stream", { value: () => new ReadableStream({ start(c) { c.enqueue(jpeg); c.close(); } }) });
    vi.spyOn(FileReader.prototype, "readAsArrayBuffer").mockImplementation(() => { throw new DOMException("No access", "NotReadableError"); });
    expect(await readPhotoSource(file)).toEqual(jpeg);
  });
  it("falls back to FileReader when the document provider stream fails", async () => {
    const file = new File([jpeg], "robot.jpg");
    Object.defineProperty(file, "stream", { value: () => new ReadableStream({ start(c) { c.error(new Error("provider failed")); } }) });
    expect(await readPhotoSource(file)).toEqual(jpeg);
  });
  it("limits streamed bytes even if the file's reported size is zero", async () => {
    const file = new File([], "large.jpg");
    const cancel = vi.fn();
    Object.defineProperty(file, "stream", { value: () => new ReadableStream({ start(c) { c.enqueue(new Uint8Array(64 * 1024 * 1024 + 1)); }, cancel }) });
    await expect(readPhotoSource(file)).rejects.toThrow(/64 MiB/);
    expect(cancel).toHaveBeenCalledOnce();
  });
});


it("recovers a document provider whose File metadata blocks both reads", async () => {
  const file = new File([jpeg], "phone-image.jpg", { type: "image/jpeg" });
  Object.defineProperty(file, "stream", { value: () => { throw new DOMException("Stale metadata", "NotReadableError"); } });
  const read = FileReader.prototype.readAsArrayBuffer;
  vi.spyOn(FileReader.prototype, "readAsArrayBuffer").mockImplementation(function(this: FileReader, blob) {
    if (blob === file) throw new DOMException("Stale metadata", "NotReadableError");
    return read.call(this, blob);
  });
  expect(await preparePhoto(file)).toEqual(jpeg);
  expect(close).toHaveBeenCalledOnce();
});

it("enforces the source limit on a fallback snapshot even when the provider reports zero size", async () => {
  const file = new File([new Uint8Array(64 * 1024 * 1024 + 1)], "oversized.jpg");
  Object.defineProperty(file, "size", { value: 0 });
  const read = FileReader.prototype.readAsArrayBuffer;
  vi.spyOn(FileReader.prototype, "readAsArrayBuffer").mockImplementation(function(this: FileReader, blob) {
    if (blob === file) throw new DOMException("Stale metadata", "NotReadableError");
    return read.call(this, blob);
  });
  await expect(readPhotoSource(file)).rejects.toThrow(/64 MiB/);
});


describe("verified feed preview preparation", () => {
  it("decodes once, preserves the full image and bounds the smaller preview including encryption overhead", async () => {
    const sizes: number[] = [];
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation(function(this: HTMLCanvasElement, callback, type) {
      sizes.push(this.width);
      const length = this.width > 960 ? 100_000 : this.width > 800 ? 40_000 : 25_000;
      callback(new Blob([new Uint8Array(length)], { type }));
    });
    const result = await preparePhotoWithPreview(new File([jpeg], "photo.jpg"));
    expect(result.bytes.length).toBe(100_000);
    expect(result.thumbnail?.length).toBe(25_000);
    expect(result.thumbnail!.length + 16).toBeLessThanOrEqual(32768);
    expect(sizes).toEqual([2600, 960, 800]);
    expect(bitmap).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });
  it("does not upload a redundant preview when the original is already small", async () => {
    const result = await preparePhotoWithPreview(new File([jpeg], "small.jpg"));
    expect(result.bytes).toEqual(jpeg);
    expect(result.thumbnail).toBeUndefined();
    expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledOnce();
  });
  it("keeps the full image if an unusual encoder cannot meet the preview budget", async () => {
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementation((_callback, type) => {
      _callback(new Blob([new Uint8Array(40_000)], { type }));
    });
    const result = await preparePhotoWithPreview(new File([jpeg], "photo.jpg"));
    expect(result.bytes.length).toBe(40_000);
    expect(result.thumbnail).toBeUndefined();
    expect(close).toHaveBeenCalledOnce();
  });
});
