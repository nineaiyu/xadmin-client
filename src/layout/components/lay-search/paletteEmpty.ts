/**
 * 命令面板「暂无结果」空态判定（纯函数，供组件与单测共用）。
 *
 * 全局检索是异步的：关键词命中为零但跨实体检索仍在途时，不能先渲染
 * 「暂无数据」——用户会以为真的没有结果（随后结果又冒出来）。
 */
export interface PaletteEmptyInput {
  /** 已输入的关键词（空串 = 未搜索） */
  keyword: string;
  historyCount: number;
  commandCount: number;
  resultCount: number;
  globalGroupCount: number;
  /** 全局检索在途 */
  globalLoading: boolean;
  /** 「问 AI」入口可见（零命中也有可执行出口） */
  hasAskAiEntry: boolean;
}

export function shouldShowPaletteEmpty(input: PaletteEmptyInput): boolean {
  if (!input.keyword) {
    return input.historyCount === 0 && input.commandCount === 0;
  }
  return (
    input.resultCount === 0 &&
    input.globalGroupCount === 0 &&
    !input.hasAskAiEntry &&
    !input.globalLoading
  );
}
