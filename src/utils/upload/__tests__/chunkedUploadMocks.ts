import { vi } from "vitest";

/**
 * 分片上传客户端测试的接口替身（init / part / complete / abort）。
 *
 * 使用方 spec 必须把本模块放在第一条 import，确保替身先于被测模块登记。
 */

/** 服务端分片口径：3000 字节 = 3 片 */
export const CHUNK = 1000;
export const FILE_SIZE = 3 * CHUNK;

export const OK = (data: unknown) => ({ code: 1000, data, detail: "" });
export const FAIL = (code: number, detail: string) => ({
  code,
  data: undefined,
  detail
});

const api = vi.hoisted(() => ({
  chunkInit: vi.fn(),
  chunkPart: vi.fn(),
  chunkComplete: vi.fn(),
  chunkAbort: vi.fn()
}));

vi.mock("@/api/file/file", () => ({ systemUploadFileApi: api }));

/** 分片接口替身（断言调用情况 / 注入应答用） */
export const chunkedUploadApi = api;

/**
 * 复位替身并给出缺省会话：新建、按 CHUNK 分片、无已收分片；逐片成功、
 * 合并返回文件记录。overrides 覆盖 init 的会话应答。
 */
export function newChunkSession(overrides: Record<string, unknown> = {}) {
  // reset（而非 clear）：清掉上个用例遗留的 mockResolvedValueOnce 队列
  Object.values(chunkedUploadApi).forEach(api => api.mockReset());
  chunkedUploadApi.chunkInit.mockResolvedValue(
    OK({
      session: "s1",
      chunk_size: CHUNK,
      received: [],
      created: true,
      ...overrides
    })
  );
  chunkedUploadApi.chunkPart.mockResolvedValue(OK({ received_count: 1 }));
  chunkedUploadApi.chunkComplete.mockResolvedValue(
    OK({ pk: 9, filename: "small.bin", filesize: FILE_SIZE })
  );
}
