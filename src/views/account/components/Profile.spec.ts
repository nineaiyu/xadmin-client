import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent, reactive, ref } from "vue";
import { ElAlert, ElButton } from "element-plus";

vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) };
});

const userInfo = reactive<Record<string, unknown>>({ posts: [] });
/** 资料回刷失败态（hook 返回面的 ref，用例按需翻转） */
const profileFailed = ref(false);
const getUserInfo = vi.fn();

vi.mock("../utils/hook", () => ({
  useUserProfileForm: () => ({
    t: (key: string) => key,
    auth: { upload: true, partialUpdate: true },
    columns: [{ prop: "nickname", label: "userinfo.nickname" }],
    userInfo,
    userinfoStore: { avatar: "" },
    userInfoFailed: profileFailed,
    getUserInfo,
    handleUpload: vi.fn(),
    handleUpdate: vi.fn()
  })
}));

import Profile from "./Profile.vue";

const PlusFormStub = defineComponent({
  name: "PlusForm",
  props: ["columns", "rules", "hasFooter", "rowProps", "labelPosition"],
  template: "<div class='plus-form-stub' />"
});

/** 岗位 tag：自定义替身（class 不带 el- 前缀，避免 elementPlus 注册面扫描误报） */
const TagChipStub = defineComponent({
  name: "ElTag",
  template: "<span class='tag-chip' />"
});

const mountPanel = () =>
  mount(Profile, {
    global: {
      components: { ElAlert, ElButton },
      stubs: {
        PlusForm: PlusFormStub,
        ElAvatar: true,
        ElButton: true,
        ElPopconfirm: true,
        ElTag: TagChipStub,
        IconifyIconOffline: true,
        "plus-field-avatar": true,
        "plus-field-operation": true
      }
    }
  });

describe("个人信息页签", () => {
  it("渲染标题并把列定义交给表单", () => {
    const wrapper = mountPanel();

    expect(wrapper.find("h3").text()).toBe("account.profile");
    const form = wrapper.findComponent(PlusFormStub);
    expect(form.props("columns")).toEqual([
      { prop: "nickname", label: "userinfo.nickname" }
    ]);
    expect(form.props("labelPosition")).toBe("top");
  });

  it("岗位为只读回显：有值时按 tag 列表渲染", async () => {
    userInfo.posts = ["研发工程师", "运维值班"];
    const wrapper = mountPanel();
    await wrapper.vm.$nextTick();

    expect(wrapper.findAll(".tag-chip").length).toBe(2);
    expect(wrapper.text()).toContain("userinfo.posts");
  });

  it("岗位为空时不渲染岗位区块", () => {
    userInfo.posts = [];
    const wrapper = mountPanel();

    expect(wrapper.findAll(".tag-chip").length).toBe(0);
  });

  it("资料加载失败：给出错误态与重试入口，重试沿用同一回刷方法", async () => {
    profileFailed.value = true;
    const wrapper = mountPanel();
    await wrapper.vm.$nextTick();

    const alert = wrapper.find('[data-testid="profile-load-failed"]');
    expect(alert.exists()).toBe(true);
    expect(alert.text()).toContain("reState.error");

    await wrapper.findComponent(ElButton).trigger("click");
    expect(getUserInfo).toHaveBeenCalledTimes(1);
    profileFailed.value = false;
  });

  it("加载正常：不渲染错误态", async () => {
    profileFailed.value = false;
    const wrapper = mountPanel();

    expect(wrapper.find('[data-testid="profile-load-failed"]').exists()).toBe(
      false
    );
  });
});
