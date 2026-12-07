// 分片上传客户端的会话生命周期守护测试（协议见服务端 system/utils/upload_chunk.py）：
// 会话创建载荷、续传口径与合并结果。用 3000 字节的小文件、服务端分片口径 1000 字节 = 3 片。
// 客户端计划尺寸被钳制在 [1MB, 20MB]（init 的 total_chunks 恒为 1），分片边界
// 一律以服务端返回的 chunk_size 为准。
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHUNK,
  chunkedUploadApi as api,
  FAIL,
  FILE_SIZE,
  newChunkSession,
  OK
} from "./chunkedUploadMocks";
import {
  makeFile,
  uploadedIndexes,
  uploadedSizes,
  type PartConfig
} from "./chunkedUploadHarness";
import {
  ChunkUploadBusinessError,
  DEFAULT_CHUNK_SIZE,
  MAX_CHUNK_SIZE,
  MIN_CHUNK_SIZE,
  uploadFileChunked
} from "@/utils/upload/chunked";
import { computeFileHash } from "@/utils/upload/contentHash";

beforeEach(() => {
  newChunkSession();
});

describe("分片上传：会话创建", () => {
  it("init 载荷带文件名 / 大小 / 分片数 / 分片尺寸 / 内容指纹，md5 透传到合并", async () => {
    const file = makeFile();

    await uploadFileChunked(file, { chunkSize: CHUNK, md5: "md5-x" });

    // 计划分片尺寸被钳到下限 1MB：3000 字节按计划只有 1 片，实际边界由服务端口径决定
    expect(api.chunkInit).toHaveBeenCalledWith({
      filename: "small.bin",
      filesize: FILE_SIZE,
      total_chunks: 1,
      chunk_size: MIN_CHUNK_SIZE,
      // 断点续传会话键：整文件 SHA-256
      content_hash: await computeFileHash(file),
      md5: "md5-x"
    });
    expect(api.chunkComplete).toHaveBeenCalledWith("s1", "md5-x");
  });

  it("分片尺寸钳制在 [1MB, 20MB]：过小取下限，过大取上限", async () => {
    await uploadFileChunked(makeFile(), { chunkSize: 1 });
    expect(api.chunkInit).toHaveBeenCalledWith(
      expect.objectContaining({
        chunk_size: MIN_CHUNK_SIZE,
        total_chunks: 1
      })
    );

    newChunkSession();
    await uploadFileChunked(makeFile(), { chunkSize: MAX_CHUNK_SIZE * 2 });
    expect(api.chunkInit).toHaveBeenCalledWith(
      expect.objectContaining({ chunk_size: MAX_CHUNK_SIZE })
    );
  });

  it("未指定分片尺寸时用服务端建议值", async () => {
    await uploadFileChunked(makeFile());

    expect(api.chunkInit).toHaveBeenCalledWith(
      expect.objectContaining({ chunk_size: DEFAULT_CHUNK_SIZE })
    );
  });

  it("Blob 入参的文件名记为 blob", async () => {
    const blob = new Blob([new Uint8Array(FILE_SIZE)]);

    await uploadFileChunked(blob, { chunkSize: CHUNK });

    expect(api.chunkInit).toHaveBeenCalledWith(
      expect.objectContaining({ filename: "blob" })
    );
  });

  it("时序为 init → 会话回调 → 逐片传输 → complete；分片请求带会话号 / 序号 / 切片", async () => {
    const log: string[] = [];
    api.chunkInit.mockImplementation(async () => {
      log.push("init");
      return OK({
        session: "s9",
        chunk_size: CHUNK,
        received: [],
        created: true
      });
    });
    const partConfigs: PartConfig[] = [];
    api.chunkPart.mockImplementation(async (_session, index, part, config) => {
      log.push(`part:${index}:${(part as Blob).size}`);
      partConfigs.push(config as PartConfig);
      return OK({ received_count: index + 1 });
    });
    api.chunkComplete.mockImplementation(async () => {
      log.push("complete");
      return OK({ pk: 9, filename: "small.bin", filesize: FILE_SIZE });
    });

    await uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      onSession: id => log.push(`session:${id}`)
    });

    expect(log).toEqual([
      "init",
      "session:s9",
      "part:0:1000",
      "part:1:1000",
      "part:2:1000",
      "complete"
    ]);
    expect(api.chunkPart.mock.calls[0].slice(0, 3)).toEqual([
      "s9",
      0,
      expect.any(Blob)
    ]);
    expect(partConfigs.map(config => typeof config.onUploadProgress)).toEqual([
      "function",
      "function",
      "function"
    ]);
  });

  it("init 业务失败抛业务错误（带业务码与详情），不进入分片传输", async () => {
    const onSession = vi.fn();
    api.chunkInit.mockResolvedValue(FAIL(1003, "quota exceeded"));

    const error = await uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      onSession
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ChunkUploadBusinessError);
    expect(error).toMatchObject({ code: 1003, message: "quota exceeded" });
    expect(onSession).not.toHaveBeenCalled();
    expect(api.chunkPart).not.toHaveBeenCalled();
    expect(api.chunkComplete).not.toHaveBeenCalled();
  });

  it("init 失败且无详情、或成功但无数据时用缺省文案", async () => {
    api.chunkInit.mockResolvedValue(FAIL(1003, ""));
    await expect(
      uploadFileChunked(makeFile(), { chunkSize: CHUNK })
    ).rejects.toMatchObject({
      code: 1003,
      message: "init upload session failed"
    });

    api.chunkInit.mockResolvedValue(OK(undefined));
    await expect(
      uploadFileChunked(makeFile(), { chunkSize: CHUNK })
    ).rejects.toMatchObject({
      code: 1000,
      message: "init upload session failed"
    });
  });
});

describe("分片上传：续传口径", () => {
  it("服务端未给出分片尺寸时沿用客户端计划（计划已被钳到 1MB：整文件 1 片）", async () => {
    api.chunkInit.mockResolvedValue(
      OK({ session: "s1", chunk_size: 0, received: [], created: true })
    );

    await uploadFileChunked(makeFile(), { chunkSize: CHUNK });

    expect(uploadedIndexes()).toEqual([0]);
    expect(uploadedSizes()).toEqual([3000]);
  });

  it("服务端分片尺寸与计划不同时按服务端口径切片（末片为余数）", async () => {
    api.chunkInit.mockResolvedValue(
      OK({ session: "s1", chunk_size: 2000, received: [], created: true })
    );

    await uploadFileChunked(makeFile(), { chunkSize: CHUNK });

    expect(uploadedIndexes()).toEqual([0, 1]);
    expect(uploadedSizes()).toEqual([2000, 1000]);
  });

  it("命中会话：跳过已收分片，其余照常传输并标记续传", async () => {
    api.chunkInit.mockResolvedValue(
      OK({ session: "s7", chunk_size: CHUNK, received: [1], created: false })
    );

    const result = await uploadFileChunked(makeFile(), { chunkSize: CHUNK });

    expect(uploadedIndexes()).toEqual([0, 2]);
    expect(result).toMatchObject({ session: "s7", resumed: true });
  });

  it("会话未新建但服务端未返回已收分片时按整文件上传，不标记续传", async () => {
    api.chunkInit.mockResolvedValue(
      OK({ session: "s7", chunk_size: CHUNK, created: false })
    );

    const result = await uploadFileChunked(makeFile(), { chunkSize: CHUNK });

    expect(uploadedIndexes()).toEqual([0, 1, 2]);
    expect(result.resumed).toBe(false);
  });

  it("续传标记以服务端已收分片为准，不按实际跳过的分片计算", async () => {
    api.chunkInit.mockResolvedValue(
      OK({ session: "s7", chunk_size: CHUNK, received: [7], created: false })
    );

    const result = await uploadFileChunked(makeFile(), { chunkSize: CHUNK });

    expect(uploadedIndexes()).toEqual([0, 1, 2]);
    expect(result.resumed).toBe(true);
  });
});

describe("分片上传：合并结果", () => {
  it("结果取合并响应；合并响应缺文件大小时用本地文件大小", async () => {
    api.chunkComplete.mockResolvedValue(
      OK({ pk: "pk-1", filename: "renamed" })
    );

    const result = await uploadFileChunked(makeFile(), { chunkSize: CHUNK });

    expect(result).toEqual({
      pk: "pk-1",
      filename: "renamed",
      filesize: FILE_SIZE,
      session: "s1",
      resumed: false
    });
  });

  it("合并成功后把进度报满，未中止的会话正常收尾", async () => {
    const progress: number[] = [];
    const signal = { aborted: false };

    await uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      signal,
      onProgress: percent => progress.push(percent)
    });

    expect(progress.at(-1)).toBe(100);
    expect(api.chunkComplete).toHaveBeenCalledWith("s1", undefined);
  });
});
