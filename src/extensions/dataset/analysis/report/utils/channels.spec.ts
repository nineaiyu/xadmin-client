import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchReportChannels = vi.fn();

vi.mock("@/extensions/dataset/api/dataset/analysis", () => ({
  fetchReportChannels: () => fetchReportChannels()
}));

import {
  FALLBACK_CHANNEL_VALUES,
  FALLBACK_IM_CHANNEL_VALUES,
  channelDisplayText,
  channelLabelKey,
  loadReportChannels
} from "./channels";

describe("channels", () => {
  beforeEach(() => {
    fetchReportChannels.mockReset();
  });

  it("后端下发值集时以其为准（含 IM 子集与渠道展示名，不再隐式推导）", async () => {
    fetchReportChannels.mockResolvedValue({
      code: 1000,
      choices_dict: {
        notify_channels: ["email", "feishu", "acme_push"],
        im_notify_channels: ["feishu", "acme_push"],
        notify_channel_labels: {
          email: "Email",
          feishu: "FeiShu",
          acme_push: "Acme Push"
        }
      }
    });
    const set = await loadReportChannels();
    expect(set).toEqual({
      channels: ["email", "feishu", "acme_push"],
      imChannels: ["feishu", "acme_push"],
      labels: { email: "Email", feishu: "FeiShu", acme_push: "Acme Push" },
      fromServer: true
    });
  });

  it("后端未下发 labels 时兜底为空对象", async () => {
    fetchReportChannels.mockResolvedValue({
      code: 1000,
      choices_dict: {
        notify_channels: ["email", "feishu"],
        im_notify_channels: ["feishu"]
      }
    });
    const set = await loadReportChannels();
    expect(set.labels).toEqual({});
    expect(set.fromServer).toBe(true);
  });

  it("元数据不可达时回落兜底清单（表单保持可用）", async () => {
    fetchReportChannels.mockRejectedValue(new Error("network down"));
    const set = await loadReportChannels();
    expect(set.channels).toEqual(FALLBACK_CHANNEL_VALUES);
    expect(set.imChannels).toEqual(FALLBACK_IM_CHANNEL_VALUES);
    expect(set.labels).toEqual({});
    expect(set.fromServer).toBe(false);
  });

  it("业务码非成功时同样回落兜底清单", async () => {
    fetchReportChannels.mockResolvedValue({ code: 1001, choices_dict: {} });
    const set = await loadReportChannels();
    expect(set.fromServer).toBe(false);
    expect(set.channels).toEqual(FALLBACK_CHANNEL_VALUES);
  });

  it("文案映射：已知取值给 i18n key，未知取值回显原文", () => {
    expect(channelLabelKey("email")).toBe("dataReport.channelEmail");
    expect(channelLabelKey("telegram")).toBeUndefined();
  });

  it("展示文案：内置走 i18n key，插件渠道取服务端 label，缺失回退原值", () => {
    const translate = (key: string) => `t:${key}`;
    const labels = { acme_push: "Acme Push", email: "Email" };
    expect(channelDisplayText("email", labels, translate)).toBe(
      "t:dataReport.channelEmail"
    );
    expect(channelDisplayText("acme_push", labels, translate)).toBe(
      "Acme Push"
    );
    expect(channelDisplayText("telegram", labels, translate)).toBe("telegram");
    expect(channelDisplayText("acme_push", {}, translate)).toBe("acme_push");
    expect(channelDisplayText("acme_push", labels)).toBe("Acme Push");
  });
});
