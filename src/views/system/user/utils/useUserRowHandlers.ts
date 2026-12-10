import { ref } from "vue";
import { useRouter } from "vue-router";
import { useConfirm } from "@/hooks/useConfirm";
import type { Ref, UnwrapNestedRefs } from "vue";
import type { RecordType } from "plus-pro-components";
import type { userApi } from "@/api/identity/user";
import type { useI18n } from "vue-i18n";
import { createUserRowActions } from "./userRowActions";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 用户行级动作：重置 MFA / 强退 / 通知 / 邀请 / 模拟（后两者二次确认）。 */
export function useUserRowHandlers({
  t,
  api,
  tableRef
}: {
  t: TFunction;
  api: UnwrapNestedRefs<typeof userApi>;
  tableRef: Ref;
}) {
  const actions = createUserRowActions({
    t,
    api,
    tableRef,
    router: useRouter(),
    confirm: useConfirm()
  });
  /** 即时写动作执行中的用户 pk：抽屉动作显示加载环，并禁用同组即时写动作 */
  const busyPk = ref("");

  const withBusy =
    <T>(task: (row: RecordType) => Promise<T> | void) =>
    (row: RecordType) => {
      if (busyPk.value) return;
      busyPk.value = String(row.pk ?? "");
      Promise.resolve(task(row)).finally(() => {
        busyPk.value = "";
      });
    };

  return {
    ...actions,
    handleResetMfa: withBusy(actions.handleResetMfa),
    handleLogout: withBusy(actions.handleLogout),
    busyPk
  };
}
