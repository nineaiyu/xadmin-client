/**
 * 分片上传 / 断点续传客户端（协议见服务端 system/utils/upload_chunk.py）。
 *
 * - init：创建会话或命中未完成会话（同内容指纹 → 服务端返回已收分片索引，断点续传）；
 *   服务端若判定「同内容文件已存在」则回 `instant` 载荷，本模块直接返回文件记录（秒传，免传分片）；
 * - part：逐片上传（已收分片跳过），单片 onUploadProgress 汇总为整体进度；
 * - complete：合并落库，返回与单请求 upload 同构的文件记录；
 * - abort：放弃会话（清理服务端分片）。
 *
 * 与单请求直传（`http.upload`）的取舍由调用方按文件大小决定：
 * 小文件直传（一次往返），大文件分片（抗网络抖动 + 绕过单请求体限制）。
 */
import { isSuccess } from "@/api/types";
import { systemUploadFileApi } from "@/api/file/file";
import { computeFileHash } from "./contentHash";

/** 服务端建议的缺省分片大小（与服务端 DEFAULT_CHUNK_SIZE 对齐，服务端会钳制） */
export const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024;
/** 与服务端同口径的分片尺寸钳制（超出会被服务端拒绝：total_chunks 校验按钳制后口径） */
export const MIN_CHUNK_SIZE = 1 * 1024 * 1024;
export const MAX_CHUNK_SIZE = 20 * 1024 * 1024;

/** 传输中断（网络错误）：会话保留，可重新调用 resume 断点续传 */
export class ChunkUploadAbortedError extends Error {
  constructor(
    public session: string,
    message = "chunk upload aborted"
  ) {
    super(message);
    this.name = "ChunkUploadAbortedError";
  }
}

/** 业务码失败（init/complete 返回非成功 code，HTTP 层不 toast，由 UI 层提示） */
export class ChunkUploadBusinessError extends Error {
  constructor(
    public code: number,
    message: string
  ) {
    super(message);
    this.name = "ChunkUploadBusinessError";
  }
}

export interface ChunkUploadOptions {
  /** 分片大小（字节）；服务端按 [1MB, 20MB] 钳制 */
  chunkSize?: number;
  /** 整体进度回调（0-100，含已完成分片与在传分片的实时进度） */
  onProgress?: (percent: number) => void;
  /** 中止信号：abort 后服务端会话保留（可续传），客户端抛 ChunkUploadAbortedError */
  signal?: { aborted: boolean };
  /** 会话创建回调：供 UI 在用户取消上传时 abort 服务端会话 */
  onSession?: (session: string) => void;
  /** 客户端可选声明整文件 md5（complete 期服务端一致性校验） */
  md5?: string;
  /** 单片传输失败重试次数（每次重试从该片起始位置整体重传） */
  partRetries?: number;
}

export interface ChunkUploadResult {
  pk: number | string;
  filename: string;
  filesize: number;
  session: string;
  resumed: boolean;
}

export function isChunkUploadAbortedError(
  error: unknown
): error is ChunkUploadAbortedError {
  return error instanceof ChunkUploadAbortedError;
}

/** 分片尺寸钳制在服务端口径 [1MB, 20MB]（服务端按钳制后的口径校验 total_chunks） */
function clampChunkSize(chunkSize: number) {
  return Math.min(Math.max(chunkSize, MIN_CHUNK_SIZE), MAX_CHUNK_SIZE);
}

/** 已就绪的上传会话：会话号、服务端口径的分片尺寸、已收分片与续传标记 */
interface ChunkSession {
  session: string;
  serverChunkSize: number;
  received: Set<number>;
  resumed: boolean;
  /** 秒传命中：init 阶段已落库，直接返回文件记录（无会话、无分片传输） */
  instant?: ChunkUploadResult;
}

/**
 * 创建（或命中）上传会话，并按服务端口径确定分片尺寸与续传起点。
 * 业务码失败抛 ChunkUploadBusinessError；会话创建成功后由调用方回调 onSession。
 */
async function initChunkSession(
  file: File | Blob,
  plan: {
    chunkSize: number;
    totalChunks: number;
    contentHash: string;
    md5?: string;
  }
): Promise<ChunkSession> {
  const initRes = await systemUploadFileApi.chunkInit({
    filename: file instanceof File ? file.name : "blob",
    filesize: file.size,
    total_chunks: plan.totalChunks,
    chunk_size: plan.chunkSize,
    content_hash: plan.contentHash,
    md5: plan.md5
  });
  if (!isSuccess(initRes) || !initRes.data) {
    throw new ChunkUploadBusinessError(
      initRes.code,
      initRes.detail || "init upload session failed"
    );
  }
  // 秒传命中：服务端已按内容指纹复用既有文件并落库，无需传分片也不需要会话
  if (initRes.data.instant && initRes.data.upload) {
    const record = initRes.data.upload;
    return {
      session: "",
      serverChunkSize: plan.chunkSize,
      received: new Set<number>(),
      resumed: false,
      instant: {
        pk: record.pk,
        filename: record.filename,
        filesize: record.filesize ?? file.size,
        session: "",
        resumed: true
      }
    };
  }
  const session = initRes.data.session;
  // 会话命中（created=false）即按服务端会话口径续传：已收分片直接跳过
  const serverChunkSize = initRes.data.chunk_size || plan.chunkSize;
  // 分片总数以服务端返回的 chunk_size 重算：init 里的 total_chunks
  // 按客户端 plan 算，服务端钳制 chunk_size 后两者口径不一致——沿用 plan 总数会偏小
  //（尾部不上传，合并产物截断）或偏大（空分片）。init 载荷仅作协商输入，此后一切以
  // 服务端口径为准。
  const received = new Set<number>(
    initRes.data.created ? [] : initRes.data.received
  );
  return { session, serverChunkSize, received, resumed: received.size > 0 };
}

/** 整体进度汇报：已传字节 + 在传字节占整文件的比例（0-100，保留一位小数） */
function createProgressReporter(
  file: File | Blob,
  onProgress?: (percent: number) => void
) {
  return (sentBytes: number, inflight = 0) => {
    const total = file.size || 1;
    const percent = Math.min(100, ((sentBytes + inflight) / total) * 100);
    onProgress?.(Math.round(percent * 10) / 10);
  };
}

/**
 * 单片传输：失败重试（整体重传该片）；重试耗尽抛出，会话保留可续传。
 * 片传完后的进度汇报（onUploaded）同样在重试范围内：汇报抛错按该片失败处理。
 */
async function uploadPartWithRetry({
  session,
  index,
  part,
  partRetries,
  signal,
  onUploadProgress,
  onUploaded
}: {
  session: string;
  index: number;
  part: Blob;
  partRetries: number;
  signal?: { aborted: boolean };
  onUploadProgress: (event: { loaded: number; total?: number }) => void;
  onUploaded: () => void;
}) {
  let attempt = 0;
  for (;;) {
    try {
      const res = await systemUploadFileApi.chunkPart(session, index, part, {
        onUploadProgress
      });
      if (!isSuccess(res)) {
        throw new ChunkUploadBusinessError(
          res.code,
          res.detail || "chunk part upload failed"
        );
      }
      onUploaded();
      return;
    } catch (error) {
      if (signal?.aborted) throw new ChunkUploadAbortedError(session);
      // 业务码失败重试无意义（服务端确定性拒绝），直接抛出
      if (error instanceof ChunkUploadBusinessError) throw error;
      attempt += 1;
      if (attempt > partRetries) throw error;
      // 退避后重试（避免瞬时抖动即放弃）
      await new Promise(resolve =>
        setTimeout(resolve, Math.min(500 * attempt, 2000))
      );
    }
  }
}

/** 顺序传输缺失分片：已收分片跳过但计入进度，每片开始前检查中止信号 */
async function uploadMissingParts({
  file,
  session,
  partRetries,
  signal,
  report
}: {
  file: File | Blob;
  session: ChunkSession;
  partRetries: number;
  signal?: { aborted: boolean };
  report: (sentBytes: number, inflight?: number) => void;
}) {
  const uploadChunkCount = Math.max(
    1,
    Math.ceil(file.size / session.serverChunkSize)
  );
  let completedBytes = 0;
  for (let index = 0; index < uploadChunkCount; index++) {
    if (signal?.aborted) throw new ChunkUploadAbortedError(session.session);
    const start = index * session.serverChunkSize;
    const end = Math.min(start + session.serverChunkSize, file.size);
    const partSize = end - start;
    const sentBefore = completedBytes;
    if (session.received.has(index)) {
      completedBytes += partSize;
      report(completedBytes);
      continue;
    }
    await uploadPartWithRetry({
      session: session.session,
      index,
      part: file.slice(start, end),
      partRetries,
      signal,
      onUploadProgress: event => {
        if (event.total) {
          report(sentBefore, (event.loaded / event.total) * partSize);
        }
      },
      onUploaded: () => {
        completedBytes = sentBefore + partSize;
        report(completedBytes);
      }
    });
  }
}

/** 合并落库：返回与单请求 upload 同构的文件记录（缺文件大小时用本地大小） */
async function completeChunkSession(
  file: File | Blob,
  session: ChunkSession,
  md5?: string
): Promise<ChunkUploadResult> {
  const completeRes = await systemUploadFileApi.chunkComplete(
    session.session,
    md5
  );
  if (!isSuccess(completeRes) || !completeRes.data) {
    throw new ChunkUploadBusinessError(
      completeRes.code,
      completeRes.detail || "complete upload session failed"
    );
  }
  return {
    pk: completeRes.data.pk,
    filename: completeRes.data.filename,
    filesize: completeRes.data.filesize ?? file.size,
    session: session.session,
    resumed: session.resumed
  };
}

/**
 * 分片上传一个 File/Blob：
 * 1. init（命中未完成会话即续传）→ 2. 顺序传缺失分片 → 3. complete 合并落库。
 * 任一片失败重试 partRetries 次后抛出（会话保留，调用方可续传或 abort）。
 */
export async function uploadFileChunked(
  file: File | Blob,
  options: ChunkUploadOptions = {}
): Promise<ChunkUploadResult> {
  const {
    chunkSize = DEFAULT_CHUNK_SIZE,
    onProgress,
    signal,
    onSession,
    md5,
    partRetries = 2
  } = options;

  const planChunkSize = clampChunkSize(chunkSize);
  const totalChunks = Math.max(1, Math.ceil(file.size / planChunkSize));
  // 内容指纹是断点续传的会话键：同名同大小但内容不同不能复用会话（否则会拼出
  // 旧前半 + 新后半）。完整读一遍文件是这项保证的成本，按 1MB 分段摘要。
  const contentHash = await computeFileHash(file);
  const session = await initChunkSession(file, {
    chunkSize: planChunkSize,
    totalChunks,
    contentHash,
    md5
  });

  const report = createProgressReporter(file, onProgress);
  // 秒传命中：全部字节视为已完成（服务端已复用既有文件），不打开会话也不传分片
  if (session.instant) {
    report(file.size);
    return session.instant;
  }
  onSession?.(session.session);

  await uploadMissingParts({ file, session, partRetries, signal, report });
  if (signal?.aborted) throw new ChunkUploadAbortedError(session.session);

  const result = await completeChunkSession(file, session, md5);
  report(file.size);
  return result;
}

/** 放弃会话（best-effort：清理失败不打扰用户，服务端过期任务兜底） */
export async function abortChunkSession(session: string) {
  try {
    await systemUploadFileApi.chunkAbort(session);
  } catch {
    // 服务端过期清理任务兜底
  }
}
