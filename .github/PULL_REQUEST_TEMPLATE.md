<!-- 标题格式：<type>(<scope>): <subject>，与 commitlint 一致 -->

## 变更说明

<!-- 做了什么、为什么；关联任务号或 Issue（Closes #xx） -->

-

## 变更类型

- [ ] feat 新功能
- [ ] fix 缺陷修复
- [ ] refactor 重构（无行为变更，纯搬迁）
- [ ] perf 性能优化
- [ ] docs 文档
- [ ] test 测试补齐
- [ ] ci/build 工程化
- [ ] ⚠️ 破坏性变更 / 涉及前后端契约（说明与 server 的同步方案）

## 自查清单

- [ ] `pnpm lint` 通过（无显式 any，no-explicit-any 为 error）
- [ ] `pnpm typecheck` 通过
- [ ] `pnpm test:coverage` 全绿（含覆盖率阈值）
- [ ] 涉及元数据契约：`pnpm gen:metadata-types` 已执行且 `src/api/types/` 已同步
- [ ] 页面开发优先 `BaseApi` + `RePlusPage`，无重复 CRUD 模板
- [ ] 用户态读写走 Pinia / utils 封装，无直接 localStorage/cookie 调用
- [ ] 新文件 ≤400 行，巨型文件拆分符合 composables 约定
- [ ] `node scripts/check-file-length.mjs` 通过（>500 行新增即失败，存量基线只减不增）
- [ ] `pnpm check:module-cycles` 通过（无未豁免的顶层静态导入环，豁免按批次登记）
- [ ] `pnpm check:as-unknown` 通过（无未登记的 `as unknown as`）
- [ ] `pnpm check:hook-length` 通过（无 ≥120 行的新增 hook 形态文件）
- [ ] 断言与环境/语言无关（locale、时区、排序等，避免本地与 CI 不一致的假绿）

## AI 协作 / 设计审查

<!-- AI 编码代理产出的改动必须逐项确认；手工改动同样建议过一遍。清单出处：../xadmin-server/docs/ai-dev-playbook.md §0.3 -->

- [ ] 复用检查：查过 recipes / 组件手册 / 同类实现，没有平行造轮
- [ ] 抽象检查：新增抽象有第二个使用方，或写明不可替代理由
- [ ] 范围检查：diff 只含任务相关文件，无顺手重构 / 格式化 / 无关文件
- [ ] 同步检查：契约 / 权限点 / 菜单 / i18n / 迁移 / 错误码按任务类型已同步
- [ ] 测试检查：新增行为有守护用例，修缺陷有复现用例
- [ ] 证据检查：命令 + 关键输出齐全，失败 / 跳过 / 未验证部分已写明

## 验证方式

<!-- 本地如何验证（操作路径/截图） -->
