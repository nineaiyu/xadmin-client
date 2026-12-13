import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";

import { FRONT_URL, login } from "./helpers";

/**
 * 分片上传协议 E2E：init → part → complete →（同内容再 init）秒传 → abort。
 *
 * 接口级用例（不经 UI 拖拽）：分片协议的关键不变量都在服务端——分片清单、
 * 合并落库、内容指纹秒传、会话作废。大文件走 UI 只会让判定依赖渲染时序。
 */

const CHUNK_SIZE = 1024 * 1024; // 服务端下限，最小请求数即可覆盖协议

/** 2MB 内容：两片各 1MB（第二片换填充，避免与别的用例同名同内容互撞） */
function buildContent(seed: string): Buffer {
  return Buffer.concat([
    Buffer.alloc(CHUNK_SIZE, 0x41),
    Buffer.from(seed.padEnd(CHUNK_SIZE, "b"))
  ]);
}

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

test.beforeEach(async ({ page }) => {
  await login(page);
});

test("分片上传可续传、合并落库，同内容再传命中秒传", async ({ page }) => {
  const stamp = Date.now();
  const filename = `e2e-chunk-${stamp}.bin`;
  const content = buildContent(`chunk-${stamp}`);
  const plan = {
    filename,
    filesize: content.length,
    total_chunks: 2,
    chunk_size: CHUNK_SIZE,
    content_hash: sha256(content)
  };

  const initResp = await page.request.post(
    `${FRONT_URL}/api/file/file/chunk/init`,
    {
      data: plan
    }
  );
  expect(initResp.ok()).toBeTruthy();
  const initBody = await initResp.json();
  expect(initBody.code, JSON.stringify(initBody)).toBe(1000);
  expect(initBody.data.instant).toBeFalsy();
  const session = initBody.data.session as string;

  for (let index = 0; index < 2; index++) {
    const part = content.subarray(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE);
    const partResp = await page.request.post(
      `${FRONT_URL}/api/file/file/chunk/part`,
      {
        multipart: {
          session,
          index: String(index),
          file: {
            name: "part",
            mimeType: "application/octet-stream",
            buffer: part
          }
        }
      }
    );
    const partBody = await partResp.json();
    expect(partBody.code, JSON.stringify(partBody)).toBe(1000);
    expect(partBody.data.received_count).toBe(index + 1);
  }

  const completeResp = await page.request.post(
    `${FRONT_URL}/api/file/file/chunk/complete`,
    { data: { pk: session } }
  );
  const completeBody = await completeResp.json();
  expect(completeBody.code, JSON.stringify(completeBody)).toBe(1000);
  expect(completeBody.data.filename).toBe(filename);
  expect(completeBody.data.filesize).toBe(content.length);

  // 同内容再 init：秒传命中（不再创建会话，直接返回可用的文件记录）
  const againResp = await page.request.post(
    `${FRONT_URL}/api/file/file/chunk/init`,
    { data: plan }
  );
  const againBody = await againResp.json();
  expect(againBody.code, JSON.stringify(againBody)).toBe(1000);
  expect(againBody.data.instant).toBeTruthy();
  expect(againBody.data.upload.filename).toBe(filename);
  expect(againBody.data.upload.pk).not.toBe(completeBody.data.pk);

  // 清理：软删除后物理清除（同名唯一性不靠清理保证，但避免库里堆 e2e 文件）
  const pks = [String(completeBody.data.pk), String(againBody.data.upload.pk)];
  for (const pk of pks) {
    await page.request.delete(`${FRONT_URL}/api/file/file/${pk}`);
  }
  await page.request.delete(`${FRONT_URL}/api/file/file/recycle/purge`, {
    data: { pks }
  });
});

test("放弃会话：未完成分片被清理且不可再续传", async ({ page }) => {
  const stamp = Date.now();
  const content = buildContent(`abort-${stamp}`);
  const initBody = await (
    await page.request.post(`${FRONT_URL}/api/file/file/chunk/init`, {
      data: {
        filename: `e2e-chunk-abort-${stamp}.bin`,
        filesize: content.length,
        total_chunks: 2,
        chunk_size: CHUNK_SIZE,
        content_hash: sha256(content)
      }
    })
  ).json();
  expect(initBody.code, JSON.stringify(initBody)).toBe(1000);
  const session = initBody.data.session as string;

  const abortBody = await (
    await page.request.post(`${FRONT_URL}/api/file/file/chunk/abort`, {
      data: { pk: session }
    })
  ).json();
  expect(abortBody.code, JSON.stringify(abortBody)).toBe(1000);

  // 作废后的会话不可再传分片（业务码拒绝，而不是 500）
  const partBody = await (
    await page.request.post(`${FRONT_URL}/api/file/file/chunk/part`, {
      multipart: {
        session,
        index: "0",
        file: {
          name: "part",
          mimeType: "application/octet-stream",
          buffer: content.subarray(0, CHUNK_SIZE)
        }
      }
    })
  ).json();
  expect(partBody.code).not.toBe(1000);
});
