import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

const mocks = vi.hoisted(() => ({
  storage: { configure: {} } as { configure: Record<string, unknown> },
  routeMeta: { title: "首页" },
  changeTitle: vi.fn(),
  translationCh: vi.fn(),
  translationEn: vi.fn(),
  confirm: vi.fn(),
  message: vi.fn(),
  checkRemoteVersion: vi.fn(),
  checkUpdatesEnabled: vi.fn(),
  setCheckUpdatesEnabled: vi.fn(),
  emit: vi.fn(),
  isSuperuser: true,
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `«${key}:${String(params.version)}»` : `«${key}»`
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: mocks.t }) }));

vi.mock("vue-router", () => ({
  useRouter: () => ({ currentRoute: { value: { meta: mocks.routeMeta } } })
}));

vi.mock("@pureadmin/utils", () => ({
  useGlobal: () => ({ $storage: mocks.storage })
}));

vi.mock("@/layout/hooks/useNav", () => ({
  useNav: () => ({ t: mocks.t, changeTitle: mocks.changeTitle })
}));

vi.mock("@/layout/hooks/useTranslationLang", async () => {
  const { ref } = await import("vue");
  const locale = ref("zh");
  return {
    useTranslationLang: () => ({
      locale,
      translationCh: mocks.translationCh,
      translationEn: mocks.translationEn
    })
  };
});

vi.mock("@/layout/hooks/timezoneOptions", () => ({
  resolveTimezoneOptions: () => [
    { label: "UTC", value: "UTC" },
    { label: "Asia/Shanghai", value: "Asia/Shanghai" }
  ]
}));

vi.mock("@/store/modules/user", () => ({
  useUserStoreHook: () => ({ is_superuser: mocks.isSuperuser })
}));

vi.mock("@/utils/message", () => ({ message: mocks.message }));

vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => mocks.confirm }));

vi.mock("@/utils/versionCheck", () => ({
  checkRemoteVersion: mocks.checkRemoteVersion
}));

vi.mock("@/utils/autoUpdate", () => ({
  checkUpdatesEnabled: mocks.checkUpdatesEnabled,
  setCheckUpdatesEnabled: mocks.setCheckUpdatesEnabled
}));

vi.mock("@/utils/mitt", () => ({
  emitter: { emit: mocks.emit, on: vi.fn(), off: vi.fn() }
}));

import { useGeneralSettings } from "../../utils/useGeneralSettings";

/** 每个用例自带一份存储快照（响应式，与 real `$storage` 同构）：
 *  `$storage.configure` 换引用写入（见 useConfigureStorage），computed 才能跟着失效 */
function setup(configure: Record<string, unknown> = {}) {
  mocks.storage = reactive({ configure: { ...configure } });
  mocks.checkUpdatesEnabled.mockReturnValue(true);
  return useGeneralSettings("1.0.0");
}

beforeEach(() => {
  mocks.isSuperuser = true;
  mocks.confirm.mockResolvedValue(true);
});

describe("useGeneralSettings 常规开关", () => {
  it("站点标题：去首尾空格落库，并主动刷新一次标签页标题", () => {
    const api = setup({ title: "旧标题" });
    expect(api.settings.title).toBe("旧标题");
    api.settings.title = "  新标题  ";
    api.titleChange();
    expect(mocks.storage.configure.title).toBe("新标题");
    expect(mocks.changeTitle).toHaveBeenCalledWith(mocks.routeMeta);
  });

  it("顶栏自动隐藏：镜像 headerMode 四态，auto-scroll 不被降级成 auto", () => {
    const api = setup({ headerFixed: true, headerMode: "auto-scroll" });
    api.settings.headerAutoHide = true;
    api.headerAutoHideChange();
    expect(mocks.storage.configure.headerAutoHide).toBe(true);
    expect(mocks.storage.configure.headerMode).toBe("auto-scroll");

    api.settings.headerAutoHide = false;
    api.headerAutoHideChange();
    expect(mocks.storage.configure.headerAutoHide).toBe(false);
    expect(mocks.storage.configure.headerMode).toBe("fixed");

    const staticApi = setup({ headerFixed: true, headerMode: "static" });
    staticApi.settings.headerAutoHide = false;
    staticApi.headerAutoHideChange();
    expect(mocks.storage.configure.headerMode).toBe("static");
  });

  it("内容区紧凑模式与动态标题各自落库", () => {
    const api = setup();
    api.settings.compactMode = true;
    api.compactModeChange();
    expect(mocks.storage.configure.compactMode).toBe(true);

    api.settings.dynamicTitle = false;
    api.dynamicTitleChange();
    expect(mocks.storage.configure.dynamicTitle).toBe(false);
  });

  it("固定顶栏：缺省为固定，显式 false 时禁用自动隐藏行", () => {
    expect(setup().headerFixed.value).toBe(true);
    expect(setup({ headerFixed: false }).headerFixed.value).toBe(false);
  });
});

describe("useGeneralSettings 站点与界面呈现", () => {
  it("界面语言复用顶栏切换链路：en 走 translationEn，其余走 translationCh", () => {
    const api = setup();
    expect(api.language.value).toBe("zh");
    expect(api.languageOptions).toHaveLength(2);

    api.language.value = "en";
    expect(mocks.translationEn).toHaveBeenCalledTimes(1);
    expect(mocks.translationCh).not.toHaveBeenCalled();

    api.language.value = "zh";
    expect(mocks.translationCh).toHaveBeenCalledTimes(1);
  });

  it("时区 / 界面密度 / 登录页布局写入存储", () => {
    const api = setup();
    expect(api.timezone.value).toBe("");
    expect(api.timezoneOptions.value.map(item => item.value)).toContain(
      "Asia/Shanghai"
    );

    api.timezone.value = "Asia/Shanghai";
    expect(mocks.storage.configure.timezone).toBe("Asia/Shanghai");

    api.uiSize.value = "small";
    expect(mocks.storage.configure.uiSize).toBe("small");
    expect(api.uiSizeOptions.value.at(-1)?.value).toBe("small");

    api.authPageLayout.value = "panel-center";
    expect(mocks.storage.configure.authPageLayout).toBe("panel-center");
  });

  it("站点提示：超管给出原文案，只读账号替换为仅管理员可修改", () => {
    mocks.isSuperuser = true;
    const editable = setup();
    expect(editable.siteWideEditable.value).toBe(true);
    expect(editable.siteWideTip("layout.siteTitleTip")).toBe(
      "«layout.siteTitleTip»"
    );

    mocks.isSuperuser = false;
    const readonly = setup();
    expect(readonly.siteWideEditable.value).toBe(false);
    expect(readonly.siteWideTip("layout.siteTitleTip")).toBe(
      "«layout.siteWideAdminOnly»"
    );
  });
});

describe("useGeneralSettings 偏好入口", () => {
  it("关闭入口需二次确认：取消则不变更、不提示", async () => {
    const api = setup();
    mocks.confirm.mockResolvedValue(false);

    await api.onPrefsEnabledChange(false);
    expect(mocks.confirm).toHaveBeenCalledWith(
      "«layout.enablePreferencesOffConfirm»"
    );
    expect(mocks.storage.configure.enablePreferences).toBeUndefined();
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it("关闭入口确认后落库并提示恢复路径", async () => {
    const api = setup();
    await api.onPrefsEnabledChange(false);
    expect(mocks.storage.configure.enablePreferences).toBe(false);
    expect(mocks.message).toHaveBeenCalledWith(
      "«layout.preferencesHiddenNotice»",
      { type: "info", duration: 5000 }
    );
  });

  it("开启入口直接落库，不弹确认", async () => {
    const api = setup({ enablePreferences: false });
    expect(api.prefsEnabled.value).toBe(false);

    await api.onPrefsEnabledChange(true);
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.storage.configure.enablePreferences).toBe(true);
  });

  it("入口位置选 none 时提示已隐藏，其余档位不提示", () => {
    const api = setup();
    expect(api.preferencesPositionOptions.value).toHaveLength(5);

    api.preferencesPosition.value = "none";
    expect(mocks.storage.configure.preferencesPosition).toBe("none");
    expect(mocks.message).toHaveBeenCalledTimes(1);

    api.preferencesPosition.value = "header";
    expect(mocks.storage.configure.preferencesPosition).toBe("header");
    expect(mocks.message).toHaveBeenCalledTimes(1);
  });

  it("复制偏好按钮显隐开关落库", () => {
    const api = setup();
    expect(api.copyPreferencesEnabled.value).toBe(true);

    api.onCopyPreferencesChange(false);
    expect(mocks.storage.configure.enableCopyPreferences).toBe(false);
    expect(api.copyPreferencesEnabled.value).toBe(false);
  });
});

describe("useGeneralSettings 检查更新", () => {
  it("自动检查更新：回落本地偏好，切换后持久化并广播全局事件", () => {
    const api = setup();
    expect(api.autoCheckUpdates.value).toBe(true);

    api.onAutoCheckUpdatesChange(false);
    expect(api.autoCheckUpdates.value).toBe(false);
    expect(mocks.setCheckUpdatesEnabled).toHaveBeenCalledWith(false);
    expect(mocks.emit).toHaveBeenCalledWith("checkUpdatesChange", false);
  });

  it("远端有新版本：以本地版本比对并提示新版本号", async () => {
    mocks.checkRemoteVersion.mockResolvedValue({
      version: "9.9.9",
      outdated: true
    });
    const api = setup();

    await api.checkUpdate();
    expect(mocks.checkRemoteVersion).toHaveBeenCalledWith("1.0.0");
    expect(mocks.message).toHaveBeenCalledWith(
      "«layout.checkUpdateFound:9.9.9»",
      { type: "warning", duration: 5000 }
    );
    expect(api.checking.value).toBe(false);
  });

  it("已是最新：给出最新提示", async () => {
    mocks.checkRemoteVersion.mockResolvedValue({
      version: "1.0.0",
      outdated: false
    });
    const api = setup();

    await api.checkUpdate();
    expect(mocks.message).toHaveBeenCalledWith("«layout.checkUpdateLatest»", {
      type: "success"
    });
  });

  it("远端不可达：提示失败并复位 loading", async () => {
    mocks.checkRemoteVersion.mockRejectedValue(new Error("404"));
    const api = setup();

    await api.checkUpdate();
    expect(mocks.message).toHaveBeenCalledWith("«layout.checkUpdateFailed»", {
      type: "error"
    });
    expect(api.checking.value).toBe(false);
  });

  it("检查进行中重复点击不重复发起请求", async () => {
    let finish!: (value: unknown) => void;
    mocks.checkRemoteVersion.mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const api = setup();

    const first = api.checkUpdate();
    await api.checkUpdate();
    expect(mocks.checkRemoteVersion).toHaveBeenCalledTimes(1);
    expect(api.checking.value).toBe(true);

    finish({ version: "1.0.0", outdated: false });
    await first;
    expect(api.checking.value).toBe(false);
  });
});
