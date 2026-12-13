import { computed } from "vue";
import { useGlobal } from "@pureadmin/utils";
import { useSettingStoreHook } from "@/store/modules/settings";
import { useConfigureStorage } from "../components/lay-setting/hooks/useConfigureStorage";

/**
 * 「隐藏侧栏」的单一读写口径。
 *
 * 侧栏不可见有两个来源：页签右键 / 最大化按钮的运行时内存态
 * （pureSetting.hiddenSideBar，同时隐藏顶栏，属「内容最大化」），以及设置面板的
 * 持久化开关（configure.sidebarHidden，只隐藏侧栏）。读取必须取并集——任一为真
 * 侧栏就不可见；面板开关只读后者时会显示「关」且切换无效。
 */
export function useSidebarHidden() {
  const pureSetting = useSettingStoreHook();
  const { $storage } = useGlobal<GlobalPropertiesApi>();
  const { storageConfigureChange } = useConfigureStorage();

  const sidebarHidden = computed({
    get: () =>
      Boolean($storage?.configure?.sidebarHidden) ||
      Boolean(pureSetting.hiddenSideBar),
    /**
     * 面板开关写入：只落持久化开关（保持「面板只隐藏侧栏、顶栏仍渲染」的既有
     * 语义）；切到关时一并复位运行时最大化态，否则最大化中切关看不到任何反馈。
     */
    set: (value: boolean) => {
      storageConfigureChange("sidebarHidden", value);
      if (!value) {
        pureSetting.changeSetting({ key: "hiddenSideBar", value: false });
      }
    }
  });

  /** 内容最大化 / 还原（页签右键菜单与页签栏按钮）：两处状态同时确定 */
  function toggleMaximize() {
    const next = !sidebarHidden.value;
    pureSetting.changeSetting({ key: "hiddenSideBar", value: next });
    // 持久化开关代表「只隐藏侧栏」：还原时必须一并清掉，否则侧栏仍不可见
    storageConfigureChange("sidebarHidden", false);
  }

  return { sidebarHidden, toggleMaximize };
}
