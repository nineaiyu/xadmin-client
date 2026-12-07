// 分片上传客户端的传输过程守护测试（协议见服务端 system/utils/upload_chunk.py）：
// 整体进度汇总、单片重试退避、业务失败与中止时序。用 3000 字节的小文件、
// 服务端分片口径 1000 字节 = 3 片（客户端计划尺寸被钳到 1MB，分片边界以服务端为准）。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHUNK,
  chunkedUploadApi as api,
  FAIL,
  FILE_SIZE,
  newChunkSession,
  OK
} from "./chunkedUploadMocks";
import {
  advance,
  makeFile,
  reportProgressOn,
  uploadedIndexes,
  uploadedSizes
} from "./chunkedUploadHarness";
import {
  ChunkUploadAbortedError,
  ChunkUploadBusinessError,
  uploadFileChunked
} from "@/utils/upload/chunked";

beforeEach(() => {
  newChunkSession();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("分片上传：整体进度", () => {
  it("在传分片的实时进度汇总到整体，保留一位小数，合并前报满", async () => {
    reportProgressOn([
      { loaded: 500, total: 1000 },
      { loaded: 250, total: 1000 },
      null
    ]);
    const progress: number[] = [];

    await uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      onProgress: percent => progress.push(percent)
    });

    expect(progress).toEqual([16.7, 33.3, 41.7, 66.7, 100, 100]);
  });

  it("上传进度事件缺少总字节数时不汇报", async () => {
    reportProgressOn([{ loaded: 500, total: 0 }, null, null]);
    const progress: number[] = [];

    await uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      onProgress: percent => progress.push(percent)
    });

    expect(progress).toEqual([33.3, 66.7, 100, 100]);
  });

  it("跳过的已收分片计入进度", async () => {
    api.chunkInit.mockResolvedValue(
      OK({
        session: "s7",
        chunk_size: CHUNK,
        received: [0, 1],
        created: false
      })
    );
    const progress: number[] = [];

    await uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      onProgress: percent => progress.push(percent)
    });

    expect(uploadedIndexes()).toEqual([2]);
    // 每个跳过的分片各报一次进度
    expect(progress).toEqual([33.3, 66.7, 100, 100]);
  });

  it("进度封顶 100", async () => {
    reportProgressOn([null, null, { loaded: 1500, total: 1000 }]);
    const progress: number[] = [];

    await uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      onProgress: percent => progress.push(percent)
    });

    expect(progress).toEqual([33.3, 66.7, 100, 100, 100]);
  });

  it("分片传完后的进度回调抛错按该片传输失败处理（走重试）", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const progress = vi.fn(() => {
      throw new Error("ui broken");
    });

    const run = uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      onProgress: progress,
      partRetries: 1
    });
    run.catch(() => undefined);
    await advance(500);

    await expect(run).rejects.toThrow("ui broken");
    // 首次 + 重试一次；合并未发起
    expect(api.chunkPart).toHaveBeenCalledTimes(2);
    expect(api.chunkComplete).not.toHaveBeenCalled();
  });

  it("空文件按 1 片空分片上传，进度恒为 0", async () => {
    api.chunkInit.mockResolvedValue(
      OK({ session: "s0", chunk_size: CHUNK, received: [], created: true })
    );
    const progress: number[] = [];

    const result = await uploadFileChunked(makeFile(0), {
      chunkSize: CHUNK,
      onProgress: percent => progress.push(percent)
    });

    expect(api.chunkInit).toHaveBeenCalledWith(
      expect.objectContaining({ filesize: 0, total_chunks: 1 })
    );
    expect(uploadedSizes()).toEqual([0]);
    expect(progress).toEqual([0, 0]);
    // 文件大小取合并响应，不取本地
    expect(result.filesize).toBe(FILE_SIZE);
  });
});

describe("分片上传：单片重试", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  it("传输失败按 500ms 递增退避后整体重传该片，重试成功后继续", async () => {
    api.chunkPart
      .mockResolvedValueOnce(OK({}))
      .mockRejectedValueOnce(new Error("network down"))
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(OK({}))
      .mockResolvedValueOnce(OK({}));

    const run = uploadFileChunked(makeFile(), { chunkSize: CHUNK });

    await advance(0);
    expect(uploadedIndexes()).toEqual([0, 1]);
    await advance(499);
    expect(uploadedIndexes()).toEqual([0, 1]);
    await advance(1);
    expect(uploadedIndexes()).toEqual([0, 1, 1]);
    await advance(999);
    expect(uploadedIndexes()).toEqual([0, 1, 1]);
    await advance(1);
    // 重试成功后下一片紧随发出：重传的是同一片的同一切片
    expect(uploadedIndexes()).toEqual([0, 1, 1, 1, 2]);
    expect(uploadedSizes()).toEqual([1000, 1000, 1000, 1000, 1000]);
    await run;

    expect(api.chunkComplete).toHaveBeenCalledTimes(1);
  });

  it("退避等待上限 2000ms", async () => {
    api.chunkPart.mockRejectedValue(new Error("network down"));

    const run = uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      partRetries: 10
    });
    run.catch(() => undefined);

    // 退避序列 500 + 1000 + 1500 = 3000ms 后发出第 4 次；第 5 次要再等满 2000ms
    await advance(3000);
    expect(api.chunkPart).toHaveBeenCalledTimes(4);
    await advance(1999);
    expect(api.chunkPart).toHaveBeenCalledTimes(4);
    await advance(1);
    expect(api.chunkPart).toHaveBeenCalledTimes(5);
    // 封顶：第 5 次失败后的等待仍是 2000ms（不封顶则是 2500ms）
    await advance(2000);
    expect(api.chunkPart).toHaveBeenCalledTimes(6);
  });

  it("重试耗尽抛出最后一次的传输错误，会话保留（不合并）", async () => {
    const failure = new Error("network down");
    api.chunkPart.mockRejectedValue(failure);

    const run = uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      partRetries: 1
    });
    run.catch(() => undefined);
    await advance(500);

    await expect(run).rejects.toBe(failure);
    expect(api.chunkPart).toHaveBeenCalledTimes(2);
    expect(api.chunkComplete).not.toHaveBeenCalled();
  });

  it("重试次数按片计：各片各自重试", async () => {
    api.chunkPart
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(OK({}))
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(OK({}))
      .mockResolvedValueOnce(OK({}));

    const run = uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      partRetries: 1
    });
    await advance(500);
    expect(uploadedIndexes()).toEqual([0, 0, 1]);
    await advance(500);
    await run;

    expect(uploadedIndexes()).toEqual([0, 0, 1, 1, 2]);
  });
});

describe("分片上传：业务失败", () => {
  it("分片业务码失败不重试，抛出业务码与详情，不合并", async () => {
    api.chunkPart.mockResolvedValue(FAIL(1003, "chunk too large"));

    const error = await uploadFileChunked(makeFile(), {
      chunkSize: CHUNK
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ChunkUploadBusinessError);
    expect(error).toMatchObject({ code: 1003, message: "chunk too large" });
    expect(api.chunkPart).toHaveBeenCalledTimes(1);
    expect(api.chunkComplete).not.toHaveBeenCalled();
  });

  it("分片业务失败且无详情时用缺省文案", async () => {
    api.chunkPart.mockResolvedValue(FAIL(1003, ""));

    await expect(
      uploadFileChunked(makeFile(), { chunkSize: CHUNK })
    ).rejects.toMatchObject({
      code: 1003,
      message: "chunk part upload failed"
    });
  });

  it("合并业务失败携带业务码，无详情时用缺省文案", async () => {
    api.chunkComplete.mockResolvedValue(FAIL(1007, ""));
    await expect(
      uploadFileChunked(makeFile(), { chunkSize: CHUNK })
    ).rejects.toMatchObject({
      code: 1007,
      message: "complete upload session failed"
    });

    api.chunkComplete.mockResolvedValue(OK(undefined));
    await expect(
      uploadFileChunked(makeFile(), { chunkSize: CHUNK })
    ).rejects.toMatchObject({
      code: 1000,
      message: "complete upload session failed"
    });
  });
});

describe("分片上传：中止", () => {
  it("进入前已中止：会话仍创建并回调，但不传分片、不合并", async () => {
    const onSession = vi.fn();

    const error = await uploadFileChunked(makeFile(), {
      chunkSize: CHUNK,
      signal: { aborted: true },
      onSession
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(ChunkUploadAbortedError);
    expect(error).toMatchObject({ session: "s1" });
    expect(api.chunkInit).toHaveBeenCalledTimes(1);
    expect(onSession).toHaveBeenCalledWith("s1");
    expect(api.chunkPart).not.toHaveBeenCalled();
    expect(api.chunkComplete).not.toHaveBeenCalled();
  });

  it("分片传输期间中止：该片失败后按中止处理，不再重试", async () => {
    const signal = { aborted: false };
    api.chunkPart.mockImplementation(async () => {
      signal.aborted = true;
      throw new Error("network down");
    });

    await expect(
      uploadFileChunked(makeFile(), { chunkSize: CHUNK, signal })
    ).rejects.toMatchObject({ name: "ChunkUploadAbortedError" });

    expect(api.chunkPart).toHaveBeenCalledTimes(1);
    expect(api.chunkComplete).not.toHaveBeenCalled();
  });

  it("最后一片完成后中止：不再合并", async () => {
    const signal = { aborted: false };
    reportProgressOn([null, null, null], index => {
      if (index === 2) signal.aborted = true;
    });

    await expect(
      uploadFileChunked(makeFile(), { chunkSize: CHUNK, signal })
    ).rejects.toMatchObject({ name: "ChunkUploadAbortedError" });

    expect(uploadedIndexes()).toEqual([0, 1, 2]);
    expect(api.chunkComplete).not.toHaveBeenCalled();
  });

  it("退避等待期间中止：等待结束后仍重传当前片，下一片开始前才中断", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const signal = { aborted: false };
    api.chunkPart.mockImplementation(async () => {
      if (signal.aborted === false && api.chunkPart.mock.calls.length === 2) {
        throw new Error("network down");
      }
      return OK({});
    });

    const run = uploadFileChunked(makeFile(), { chunkSize: CHUNK, signal });
    run.catch(() => undefined);
    await advance(0);
    expect(uploadedIndexes()).toEqual([0, 1]);
    signal.aborted = true;
    await advance(500);
    await run.catch(() => undefined);

    expect(uploadedIndexes()).toEqual([0, 1, 1]);
    expect(api.chunkComplete).not.toHaveBeenCalled();
  });
});
