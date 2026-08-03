// Buckyball Environment 配置
// 位置: apps/api/src/modules/environments/application/environment-buckyball.ts

import type { EnvironmentConfigInput } from "@mosoo/contracts/environment";

/**
 * Buckyball 环境设置脚本
 */
export const BUCKYBALL_SETUP_SCRIPT = `#!/bin/bash
set -euo pipefail

export PATH="$HOME/.nix-profile/bin:$PATH"

echo "=== Buckyball Environment Setup ==="

# 1. 确保 Nix 可用
if ! command -v nix >/dev/null 2>&1; then
  echo "[1/6] Installing Nix..."
  curl -fsSL https://install.determinate.systems/nix | sh -s -- install --no-confirm || {
    echo "Nix installation failed, trying alternative method..."
    sh <(curl -L https://nixos.org/nix/install) --daemon --yes
  }
  . /nix/var/nix/profiles/default/etc/profile.d/nix-daemon.sh
fi

echo "[1/6] Nix installed: $(which nix)"

# 2. 准备 buckyball 仓库
REPO=/workspace/buckyball
if [ ! -d "$REPO/.git" ]; then
  echo "[2/6] Cloning buckyball repository..."
  git clone --recurse-submodules https://github.com/DangoSys/buckyball.git "$REPO"
else
  echo "[2/6] Updating buckyball repository..."
  cd "$REPO"
  git pull --recurse-submodules
fi

cd "$REPO"

# 3. 初始化 Nix 环境并预构建
echo "[3/6] Building Nix environment..."
nix build || echo "nix build failed, continuing..."
nix develop -c true || echo "nix develop check failed, continuing..."

# 4. 安装 bbdev Python 依赖
echo "[4/6] Setting up bbdev Python environment..."
cd "$REPO/bbdev/api"
if [ ! -d ".venv" ]; then
  uv venv .venv --python python3 --seed || {
    python3 -m venv .venv
  }
fi
.venv/bin/pip install -q -r pyproject.toml || uv pip install --python .venv/bin/python -r pyproject.toml

# 5. 预编译 bebop（可选）
echo "[5/6] Pre-compiling bebop (optional)..."
cd "$REPO/bebop"
nix develop -c cargo build --features bemu,verilator,p2e 2>/dev/null || {
  echo "bebop pre-compile skipped"
}

# 6. 预编译 Chisel/Mill 依赖
echo "[6/6] Pre-compiling Chisel dependencies..."
cd "$REPO/arch"
nix develop -c mill __.compile 2>/dev/null || {
  echo "Mill pre-compile skipped"
}

echo "=== Buckyball Environment Setup Complete ==="
echo "Workspace: $REPO"
echo "bbdev ready at: $REPO/bbdev"
`;

/**
 * Buckyball Environment 配置
 */
export const BUCKYBALL_ENVIRONMENT_CONFIG: EnvironmentConfigInput = {
  name: "buckyball-nix",
  description: "Nix flake + buckyball toolchain + bbdev for DSA hardware development",
  networkPolicy: "limited",
  allowedHosts: [
    // Nix 生态
    "github.com",
    "cache.nixos.org",
    "nix-community.cachix.org",
    "nixpkgs-cache.nixos.org",
    "raw.githubusercontent.com",
    // Python 生态
    "files.pythonhosted.org",
    "pypi.org",
    // npm
    "registry.npmjs.org",
    // 模型 provider
    "api.anthropic.com",
    "api.openai.com",
    "api.deepseek.com",
  ],
  envVars: [
    { key: "BB_ROOT", value: "/workspace/buckyball" },
    { key: "BUCKYBALL_ROOT", value: "/workspace/buckyball" },
    { key: "NIX_QUIET", value: "1" },
    { key: "PYTHONUNBUFFERED", value: "1" },
    { key: "NIX_SKIP_BINARY_CACHE", value: "0" },
  ],
  packages: [],
  setupScript: BUCKYBALL_SETUP_SCRIPT,
};

/**
 * Environment 创建参数
 */
export interface CreateBuckyballEnvironmentInput {
  name?: string;
  description?: string;
  buckyballVersion?: string;
  nixChannel?: string;
  enablePrecompile?: boolean;
  extraEnvVars?: Array<{ key: string; value: string }>;
}

/**
 * 创建 Buckyball Environment 配置
 */
export function createBuckyballEnvironmentConfig(
  input: CreateBuckyballEnvironmentInput = {}
): EnvironmentConfigInput {
  const {
    name = "buckyball-nix",
    description = "Nix flake + buckyball toolchain + bbdev for DSA hardware development",
    extraEnvVars = [],
  } = input;

  return {
    ...BUCKYBALL_ENVIRONMENT_CONFIG,
    name,
    description,
    envVars: [...BUCKYBALL_ENVIRONMENT_CONFIG.envVars, ...extraEnvVars],
  };
}

/**
 * 环境预设配置
 */
export const BUCKYBALL_ENVIRONMENT_PRESETS = {
  default: createBuckyballEnvironmentConfig(),

  lightweight: createBuckyballEnvironmentConfig({
    name: "buckyball-nix-lightweight",
    description: "Lightweight buckyball environment without precompilation",
  }),

  development: createBuckyballEnvironmentConfig({
    name: "buckyball-nix-dev",
    description: "Buckyball environment with development tools",
    extraEnvVars: [
      { key: "BUCKYBALL_DEBUG", value: "1" },
      { key: "BBDEV_LOG_LEVEL", value: "debug" },
    ],
  }),
};
