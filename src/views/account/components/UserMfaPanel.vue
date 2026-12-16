<script lang="ts" setup>
import OverlayDialog from "@/components/overlay/OverlayDialog.vue";
import ReStateContainer from "@/components/ReStateContainer";
/**
 * 个人 MFA 安全管理：OTP(TOTP) 绑定 / 开关 / 解绑 / 恢复码。
 * - 关闭：仅停用登录二次验证开关，密钥保留，重新开启时校验一次动态码即可（无需重新扫码）；
 *   关闭为敏感操作：未二次验证时后端返回 412，由 http 层全局验证弹窗接管后自动重发。
 * - 解绑：清除密钥（恢复码一并作废），重新开启需重新扫码；同为敏感操作。
 * - 恢复码：绑定确认成功时一次性展示；已绑定态可查剩余数量并重新生成（敏感操作）。
 * 排版对齐同页「个人信息」面板：上置标签的普通 el-form，控件与说明左缘同卡片内边距，
 * 操作按钮置于无标签的尾部 form-item。
 * 状态与动作接线见 utils/useMfaPanel.ts（绑定流程 / 动态码开关 / 恢复码分别见其子 hook）。
 */
import { dialogSize } from "@/components/ReDialog/size";
import { useMfaPanel } from "../utils/useMfaPanel";
import { ReQrcode } from "./ReQrcode";

defineOptions({
  name: "EditUserMfa"
});

const {
  statusLoading,
  statusLoadFailed,
  status,
  statusText,
  loadStatus,
  handleClose,
  handleDisable,
  bindInfo,
  bindLoading,
  code,
  handleStartBind,
  handleConfirmBind,
  verifyCode,
  openLoading,
  testLoading,
  handleOpen,
  handleTest,
  recoveryCodes,
  recoveryDialogVisible,
  regenerateLoading,
  recoveryRemainText,
  handleRegenerate,
  handleCopyCodes
} = useMfaPanel();
</script>

<template>
  <div v-loading="statusLoading">
    <ReStateContainer :state="statusLoadFailed ? 'error' : 'ready'">
      <template #error>
        <el-alert
          type="error"
          :closable="false"
          show-icon
          :title="$t('mfa.statusLoadFailed')"
        >
          <el-button link type="primary" size="small" @click="loadStatus">
            {{ $t("buttons.reload") }}
          </el-button>
        </el-alert>
      </template>
      <el-form label-position="top">
        <el-form-item :label="$t('mfa.otpStatus')">
          <div class="w-full">
            <el-tag size="small" :type="status.enabled ? 'success' : 'info'">
              {{ statusText() }}
            </el-tag>
            <el-alert
              :title="
                status.enabled
                  ? $t('mfa.otpEnabledTip')
                  : status.bound
                    ? $t('mfa.otpClosedTip')
                    : $t('mfa.otpDisabledTip')
              "
              :type="status.enabled ? 'info' : 'warning'"
              :closable="false"
              show-icon
              class="mt-2! w-full!"
            />
          </div>
        </el-form-item>

        <!-- 恢复码：已绑定即可查看剩余数量并重新生成（重新生成为敏感操作走全局验证弹窗） -->
        <el-form-item v-if="status.bound" :label="$t('mfa.recoveryRemaining')">
          <div class="flex w-full items-center gap-2">
            <el-tag size="small" type="info">{{ recoveryRemainText }}</el-tag>
            <el-button
              size="small"
              :loading="regenerateLoading"
              @click="handleRegenerate"
            >
              {{ $t("mfa.recoveryRegenerate") }}
            </el-button>
          </div>
        </el-form-item>

        <!-- 未绑定：发起绑定 → 扫码 → 输码确认 -->
        <template v-if="!status.bound">
          <el-form-item v-if="!bindInfo">
            <el-button
              type="primary"
              :loading="bindLoading"
              @click="handleStartBind"
            >
              {{ $t("mfa.startBind") }}
            </el-button>
          </el-form-item>
          <template v-else>
            <el-form-item :label="$t('mfa.scanTip')">
              <div class="flex flex-col gap-1">
                <ReQrcode :text="bindInfo.uri" :width="160" />
                <span class="text-xs text-(--el-text-color-secondary)">
                  {{
                    $t("labels.labelValue", {
                      label: $t("mfa.manualEntry"),
                      value: bindInfo.secret
                    })
                  }}
                </span>
              </div>
            </el-form-item>
            <el-form-item :label="$t('mfa.code')">
              <el-input
                v-model="code"
                class="w-55!"
                :placeholder="$t('mfa.codePlaceholder')"
                clearable
                @keyup.enter="handleConfirmBind"
              />
            </el-form-item>
            <el-form-item>
              <el-button
                type="primary"
                :loading="bindLoading"
                @click="handleConfirmBind"
              >
                {{ $t("mfa.confirmBind") }}
              </el-button>
              <el-button @click="bindInfo = null">{{
                $t("mfa.cancelBind")
              }}</el-button>
            </el-form-item>
          </template>
        </template>

        <!-- 已绑定且开启：动态码可校验自检 / 关闭开关（保留密钥）/ 解绑（清除密钥），
           关闭与解绑均为敏感操作走全局验证弹窗 -->
        <template v-else-if="status.enabled">
          <el-form-item :label="$t('mfa.code')">
            <el-input
              v-model="verifyCode"
              class="w-55!"
              :placeholder="$t('mfa.codePlaceholder')"
              clearable
              @keyup.enter="handleTest"
            />
          </el-form-item>
          <el-form-item>
            <el-button :loading="testLoading" @click="handleTest">{{
              $t("mfa.testKey")
            }}</el-button>
            <el-popconfirm
              :title="$t('mfa.closeConfirmTip')"
              width="260"
              @confirm="handleClose"
            >
              <template #reference>
                <el-button type="warning" plain>{{
                  $t("mfa.closeMfa")
                }}</el-button>
              </template>
            </el-popconfirm>
            <el-popconfirm
              :title="$t('mfa.disableConfirmTip')"
              width="260"
              @confirm="handleDisable"
            >
              <template #reference>
                <el-button type="danger" plain>{{
                  $t("mfa.disableBind")
                }}</el-button>
              </template>
            </el-popconfirm>
          </el-form-item>
        </template>

        <!-- 已绑定但开关关闭：动态码可校验自检 / 重新开启（无需重新扫码）/ 解绑 -->
        <template v-else>
          <el-form-item :label="$t('mfa.code')">
            <el-input
              v-model="verifyCode"
              class="w-55!"
              :placeholder="$t('mfa.codePlaceholder')"
              clearable
              @keyup.enter="handleOpen"
            />
          </el-form-item>
          <el-form-item>
            <el-button
              type="primary"
              :loading="openLoading"
              @click="handleOpen"
            >
              {{ $t("mfa.openMfa") }}
            </el-button>
            <el-button :loading="testLoading" @click="handleTest">{{
              $t("mfa.testKey")
            }}</el-button>
            <el-popconfirm
              :title="$t('mfa.disableConfirmTip')"
              width="260"
              @confirm="handleDisable"
            >
              <template #reference>
                <el-button type="danger" plain>{{
                  $t("mfa.disableBind")
                }}</el-button>
              </template>
            </el-popconfirm>
          </el-form-item>
        </template>
      </el-form>
    </ReStateContainer>

    <OverlayDialog
      v-model="recoveryDialogVisible"
      :title="$t('mfa.recoveryTitle')"
      :width="dialogSize('sm')"
      append-to-body
      :close-on-click-modal="false"
    >
      <el-alert
        :title="$t('mfa.recoveryTip')"
        type="warning"
        :closable="false"
        show-icon
        class="mb-3!"
      />
      <div class="grid grid-cols-2 gap-2 font-mono">
        <span
          v-for="item in recoveryCodes"
          :key="item"
          class="rounded border border-(--el-border-color-lighter) px-2 py-1 text-center text-sm"
        >
          {{ item }}
        </span>
      </div>
      <template #footer>
        <el-button @click="handleCopyCodes">{{
          $t("mfa.recoveryCopyAll")
        }}</el-button>
        <el-button type="primary" @click="recoveryDialogVisible = false">{{
          $t("mfa.recoverySaved")
        }}</el-button>
      </template>
    </OverlayDialog>
  </div>
</template>
