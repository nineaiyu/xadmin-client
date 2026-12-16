/**
 * ExtensionSlot 对外类型（props 单一来源，组件与消费端共用）。
 *
 * 宿主扩展槽位：按槽位名渲染已注册扩展的 `shellSlots` 贡献（按 `order` 升序）。
 */

export interface ExtensionSlotProps {
  /** 宿主槽位名（如 `navbar-actions`） */
  name: string;
}
