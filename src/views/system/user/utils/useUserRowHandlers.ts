import { useRouter } from "vue-router";
import { useConfirm } from "@/hooks/useConfirm";
import type { Ref, UnwrapNestedRefs } from "vue";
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
  return createUserRowActions({
    t,
    api,
    tableRef,
    router: useRouter(),
    confirm: useConfirm()
  });
}
