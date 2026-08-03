# Buckyball Agent Runtime 快速开始指南

本指南帮助你在 mosoo 中快速设置和使用 Buckyball Agent Runtime。

## 前置条件

1. mosoo 服务已部署
2. buckyball 仓库可访问 (https://github.com/DangoSys/buckyball)
3. Nix 已安装或可在 Docker 中安装

## Web UI 开箱即用 (推荐)

### 1. 创建 Buckyball Environment

1. 进入 mosoo Web 界面
2. 导航到 **Environments** 页面
3. 点击 **Create environment**
4. 点击 **Buckyball DSA Template** 按钮自动填充配置
5. 点击 **Create environment**

### 2. 创建 Buckyball Agent

1. 导航到 **Agents** 页面
2. 点击 **New Agent**
3. 输入 Agent 名称
4. 在 Runtime 选择中选择 **Buckyball DSA**
5. 选择适合的 Model (推荐 Claude Sonnet 5)
6. 在 **Skills** 中选择 buckyball 相关 skills:
   - `buckyball-ball` - 创建新的 Ball
   - `buckyball-verify` - 验证设计
   - `buckyball-check` - 检查注册一致性
   - `buckyball-debug` - 调试问题
   - `buckyball-optimize` - 优化 PPA
   - `buckyball-waveform` - 波形分析
7. 在 **Environment** 中选择刚创建的 `buckyball-nix` environment
8. 点击 **Create**

### 3. 与 Agent 交流

1. 进入刚创建的 Agent 详情页面
2. 在 **Preview** 或 **Live** tab 中开始对话
3. 例如:
   - "帮我创建一个玩具芯片toy的matmul加速器"
   - "验证设计是否正确"
   - "分析性能瓶颈"

## 命令行快速开始

### 1. 构建 Nix 环境（可选，预构建加速）

```bash
cd /workspace
git clone --recurse-submodules https://github.com/DangoSys/buckyball.git
cd buckyball
nix build
nix develop -c true
```

### 2. Runtime 已预配置

Buckyball runtime 已在 `runtime-catalog.jsonc` 中预配置，直接在 Web UI 中选择即可使用。
    "networkPolicy": "limited",
    "allowedHosts": ["github.com", "cache.nixos.org"],
    "setupScript": "<see docs/design/buckyball-agent-runtime-impl.md>"
  }'
```

### 4. 创建 Agent

```bash
curl -X POST http://localhost:3000/api/agents \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Buckyball Architect",
    "runtimeId": "buckyball",
    "environmentId": "<environment-id>",
    "skills": ["buckyball-ball", "buckyball-verify"],
    "mcpBindings": [{
      "name": "buckyball-dev",
      "config": {
        "kind": "sandbox-stdio",
        "command": ["nix", "develop", "-c", "python3", "bbdev/mcp/__main__.py"],
        "cwd": "/workspace/buckyball",
        "env": {"NIX_QUIET": "1", "BUCKYBALL_ROOT": "/workspace/buckyball"}
      }
    }]
  }'
```

### 5. 开始对话

在 mosoo Console 中选择 Buckyball Agent，开始对话：

```
User: Validate toy chip
Agent: [调用 validate MCP 工具]
Agent: toy chip 验证通过，所有 6 个不变量检查通过。
```

## 常用命令

### 验证注册

```
User: validate toy
```

### 编译芯片

```
User: build compiler for toy chip
Agent: [调用 bbdev_compiler_build]
```

### 运行仿真

```
User: run verilator simulation for toy_matmul
Agent: [调用 bbdev_bebop_verilator_run]
```

### 综合分析

```
User: run yosys synthesis and analyze PPA
Agent: [调用 bbdev_yosys_synth 并分析报告]
```

## MCP 工具参考

| 工具 | 参数 | 用途 |
|------|------|------|
| `validate` | chip, balldomain? | 验证 TOML 注册 |
| `bbdev_compiler_build` | chip, stable? | 编译工具链 |
| `bbdev_workload_build` | chip | 编译 workload |
| `bbdev_bemu_sim` | chip, binary | BEMU 仿真 |
| `bbdev_bebop_verilator_run` | binary, config, jobs? | RTL 仿真 |
| `bbdev_yosys_synth` | chip, top | 综合与 PPA |

## Docker 部署

```bash
# 启动服务
docker-compose -f deploy/docker-compose.buckyball.yaml up -d

# 查看日志
docker-compose -f deploy/docker-compose.buckyball.yaml logs -f

# 停止服务
docker-compose -f deploy/docker-compose.buckyball.yaml down
```

## Kubernetes 部署

```bash
# 应用配置
kubectl apply -f deploy/kubernetes/buckyball-runtime.yaml

# 检查状态
kubectl get pods -n mosoo

# 查看日志
kubectl logs -n mosoo deployment/mosoo-buckyball
```

## 故障排除

### Nix 安装失败

```bash
# 使用官方安装脚本
sh <(curl -L https://nixos.org/nix/install) --daemon --yes

# 或使用 Determinate Systems 安装器
curl -fsSL https://install.determinate.systems/nix | sh -s -- install
```

### bbdev 启动失败

```bash
# 检查 Python 虚拟环境
cd /workspace/buckyball/bbdev/api
source .venv/bin/activate
python -c "import bbdev"

# 重新安装依赖
pip install -r pyproject.toml
```

### MCP 连接问题

```bash
# 测试 MCP server
cd /workspace/buckyball
nix develop -c python3 bbdev/mcp/__main__.py

# 手动测试工具调用
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' | \
  nix develop -c python3 bbdev/mcp/__main__.py
```

## 产物位置

| 产物类型 | 路径 |
|----------|------|
| Verilog RTL | `arch/generated-src/**/*.v` |
| 仿真日志 | `arch/log/<timestamp>/stdout.log` |
| 波形文件 | `arch/log/<timestamp>/sim.vcd` |
| PPA 报告 | `bbdev/api/steps/yosys/log/*.txt` |

## 获取帮助

- 原设计文档: `docs/design/buckyball-agent-runtime.md`
- 实现方案: `docs/design/buckyball-agent-runtime-impl.md`
- 实现状态: `docs/design/IMPLEMENTATION_STATUS.md`
- buckyball 仓库: https://github.com/DangoSys/buckyball
