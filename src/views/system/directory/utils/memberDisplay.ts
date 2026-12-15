import { formatList } from "@/utils/listFormat";
import type { DirectoryMember } from "@/api/identity/directory";

/** 头像缺省字：昵称 / 用户名首字母（都为空时回退问号，避免空头像） */
export function memberInitial(row: DirectoryMember): string {
  return (row.nickname || row.username || "?").slice(0, 1).toUpperCase();
}

/** 资料区是否可展示（部门 / 邮箱 / 手机全空时收敛为一行提示） */
export function hasMemberProfile(row: DirectoryMember): boolean {
  return Boolean(row.dept?.name || row.email || row.phone);
}

/** 岗位全名（列表视图标签截断时以 title 兜底展示全部） */
export function memberPostNames(row: DirectoryMember, locale?: string): string {
  return formatList(
    (row.posts || []).map(item => item.name),
    locale
  );
}
