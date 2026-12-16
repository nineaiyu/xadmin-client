import { describe, expect, it } from "vitest";
import { sha256Hex } from "../runtimeChecksum";

describe("sha256Hex", () => {
  it("匹配标准 SHA-256 向量（空串 / abc / 多块输入）", () => {
    expect(sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    expect(
      sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")
    ).toBe("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  });

  it("接受 Uint8Array 字节输入", () => {
    const bytes = new TextEncoder().encode("abc");
    expect(sha256Hex(bytes)).toBe(sha256Hex("abc"));
    expect(bytes).toHaveLength(3);
  });
});
