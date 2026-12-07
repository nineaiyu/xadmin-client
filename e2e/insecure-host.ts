/**
 * E2E「非安全上下文」档专用主机名（消费方：insecure-context-login.e2e.ts 与
 * vite.config.ts 的 `server.allowedHosts`）。
 *
 * Chromium 以主机名解析规则把它映射到回环地址：对浏览器而言这是一个非可信来源
 * （既不是 localhost 也不是 IP 字面量），`window.isSecureContext === false`，等价于
 * 「局域网 IP + HTTP」部署形态；dev server 仍只绑回环地址，仅放行该 Host 头。
 */
export const E2E_INSECURE_HOST = "xadmin-e2e-insecure.test";
