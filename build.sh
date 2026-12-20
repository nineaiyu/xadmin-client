#!/bin/bash
#

VERSION=$1

node_images="registry.cn-beijing.aliyuncs.com/nineaiyu/node:26.14.0-slim"

npm_mirror="https://registry.npmmirror.com"

# Node 25+ 镜像不再自带 corepack，pnpm 改由 npm 钉版安装（版本与 Dockerfile-base 一致）
cmd='npm install -g pnpm@11.25.0 \
    && cd /app && pnpm install --frozen-lockfile && pnpm build'

if [[ -n ${VERSION} ]]; then
sed -i "s@\"Version\": .*@\"Version\": \"${VERSION/v/}\",@" public/platform-config.json  \
    && sed -i "s@\"version\": .*@\"version\": \"${VERSION/v/}\",@" package.json
fi

docker run --rm -it -v ./:/app -e TZ=Asia/Shanghai \
    -e npm_config_registry=${npm_mirror} \
    -e VITE_MODULE_PRESET="${VITE_MODULE_PRESET:-full}" \
    -e VITE_MODULE_ENABLE="${VITE_MODULE_ENABLE:-}" \
    -e VITE_MODULE_DISABLE="${VITE_MODULE_DISABLE:-}" \
    -e VITE_PACKAGE_DISABLE="${VITE_PACKAGE_DISABLE:-}" \
    ${node_images} sh -c "${cmd}"

# 产物在 dist/；托管与反代栈已迁至 xadmin-installer/deploy/web/（DIST_DIR 指向本 dist）

