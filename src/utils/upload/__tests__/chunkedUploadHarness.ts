import { vi } from "vitest";
import { chunkedUploadApi, FILE_SIZE, OK } from "./chunkedUploadMocks";

/** 分片上传测试夹具：小文件、分片请求读取、逐片进度事件、假时钟推进 */

export type ProgressEvent = { loaded: number; total: number };
export type PartConfig = { onUploadProgress?: (event: ProgressEvent) => void };

/** 小文件：断言切片与跳过、进度汇总（Blob 切片零拷贝） */
export function makeFile(sizeBytes = FILE_SIZE) {
  return new File([new Uint8Array(sizeBytes)], "small.bin", {
    type: "application/octet-stream"
  });
}

/** 已发出分片请求的序号序列 */
export const uploadedIndexes = () =>
  chunkedUploadApi.chunkPart.mock.calls.map(call => call[1]);

/** 已发出分片请求的切片大小序列 */
export const uploadedSizes = () =>
  chunkedUploadApi.chunkPart.mock.calls.map(call => (call[2] as Blob).size);

/** 逐片发出上传进度事件（按序号取事件，null 表示该片没有进度事件） */
export function reportProgressOn(
  events: Array<ProgressEvent | null>,
  afterReport: (index: number) => void = () => undefined
) {
  chunkedUploadApi.chunkPart.mockImplementation(
    async (_session, index, _part, config) => {
      const event = events[index];
      if (event) (config as PartConfig).onUploadProgress?.(event);
      afterReport(index);
      return OK({ received_count: index + 1 });
    }
  );
}

/** 推进假时钟并让已排队的微任务跑完（退避计时器由此得以注册 / 触发） */
export const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
