import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  hasAuth: vi.fn((_code: string) => true)
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/router/utils", () => ({ hasAuth: mocks.hasAuth }));
vi.mock("@/api/system/settings", () => ({
  settingsBasicApi: {},
  settingsMonitorApi: {}
}));
vi.mock("@/store/modules/watermark", () => ({
  useWatermarkStoreHook: () => ({ refreshSiteWatermark: vi.fn() })
}));
// 骨架桩：按 panes 渲染面板（与真实骨架同语义）
vi.mock("@/views/settings/components/settings-shell/index.vue", () => ({
  default: {
    name: "Setting",
    props: ["panes"],
    template: `<div>
      <template v-for="pane in panes" :key="pane.key">
        <slot :name="pane.key" />
      </template>
    </div>`
  }
}));
vi.mock("@/views/settings/components/settings-shell/SettingItem.vue", () => ({
  default: {
    name: "SettingItem",
    template: "<div data-testid='monitor-item' />"
  }
}));
vi.mock("./components/WatermarkSetting.vue", () => ({
  default: {
    name: "WatermarkSetting",
    props: ["item"],
    template: "<div data-testid='watermark-setting' />"
  }
}));

import Setting from "@/views/settings/components/settings-shell/index.vue";
import WatermarkSetting from "./components/WatermarkSetting.vue";
import index from "./index.vue";

const mountPage = () => mount(index, { global: {} });

/** Setting 面板装配的 auth 形态（settingItemProps.auth 子集） */
type TabAuth = { auth?: { partialUpdate?: boolean; retrieve: boolean } };
type PaneLike = {
  key?: string;
  desc?: string;
  item?: TabAuth & {
    formMaxWidth?: number;
    columnDecorator?: (column: Record<string, unknown>) => void;
  };
};

const getBasicAuth = (wrapper: ReturnType<typeof mountPage>) =>
  (wrapper.findComponent(Setting).props("panes") as PaneLike[])[0]!.item!.auth!;

const getWatermarkAuth = (wrapper: ReturnType<typeof mountPage>) =>
  (wrapper.findComponent(WatermarkSetting).props("item") as TabAuth).auth!;

describe("SettingBasic 面板权限位拆分", () => {
  it("基本面板按 SettingBasic 判权，水印面板按 SettingWatermark 独立判权", () => {
    mocks.hasAuth.mockReturnValue(true);
    const wrapper = mountPage();

    const basicAuth = getBasicAuth(wrapper);
    const watermarkAuth = getWatermarkAuth(wrapper);

    expect(basicAuth.partialUpdate).toBe(true);
    expect(basicAuth.retrieve).toBe(true);
    expect(mocks.hasAuth).toHaveBeenCalledWith("partialUpdate:SettingBasic");
    expect(mocks.hasAuth).toHaveBeenCalledWith("retrieve:SettingBasic");

    expect(watermarkAuth.partialUpdate).toBe(true);
    expect(watermarkAuth.retrieve).toBe(true);
    expect(mocks.hasAuth).toHaveBeenCalledWith(
      "partialUpdate:SettingWatermark"
    );
    expect(mocks.hasAuth).toHaveBeenCalledWith("retrieve:SettingWatermark");
  });

  it("仅回收水印权限位时不影响基本面板，且水印页签不渲染", () => {
    mocks.hasAuth.mockImplementation(
      (code: string) => !code.endsWith(":SettingWatermark")
    );
    const wrapper = mountPage();

    expect(getBasicAuth(wrapper).retrieve).toBe(true);
    expect(wrapper.findComponent(WatermarkSetting).exists()).toBe(false);
    expect(
      (wrapper.findComponent(Setting).props("panes") as PaneLike[]).map(
        pane => pane.key
      )
    ).toEqual(["basic", "monitor"]);
  });

  it("仅持水印只读权限时水印页签仍渲染", () => {
    mocks.hasAuth.mockImplementation(
      (code: string) =>
        code === "retrieve:SettingWatermark" || code.endsWith(":SettingBasic")
    );
    const wrapper = mountPage();

    expect(getWatermarkAuth(wrapper).retrieve).toBe(true);
    expect(wrapper.findComponent(WatermarkSetting).exists()).toBe(true);
  });
});

describe("SettingBasic 面板布局", () => {
  const basicPane = (wrapper: ReturnType<typeof mountPage>) =>
    (wrapper.findComponent(Setting).props("panes") as PaneLike[])[0]!;

  it("基本面板带描述文案与放宽的表单宽度", () => {
    mocks.hasAuth.mockReturnValue(true);
    const wrapper = mountPage();
    const pane = basicPane(wrapper);

    expect(pane.desc).toBe("settingBasic.desc");
    expect(pane.item?.formMaxWidth).toBe(1040);
  });

  it("短控件给半宽列、站点地址保持默认整行（窄屏回退整行）", () => {
    mocks.hasAuth.mockReturnValue(true);
    const wrapper = mountPage();
    const decorate = basicPane(wrapper).item?.columnDecorator;
    expect(decorate).toBeTypeOf("function");

    const half: Record<string, unknown> = {
      _column: { key: "x" },
      prop: "PERMISSION_FIELD_ENABLED"
    };
    decorate!(half);
    expect(half["colProps"]).toEqual({
      xs: 24,
      sm: 24,
      md: 12,
      lg: 12,
      xl: 12
    });

    const full: Record<string, unknown> = {
      _column: { key: "x" },
      prop: "SITE_URL"
    };
    decorate!(full);
    expect(full["colProps"]).toBeUndefined();
  });
});
