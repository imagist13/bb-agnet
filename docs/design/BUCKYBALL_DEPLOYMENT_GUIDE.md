# Buckyball DSA Agent 部署使用指南

## 系统架构

```
┌─────────────────────────────────────────────────────────────┐
│                     mosoo Web UI                             │
│  (创建 Agent → 选择 Buckyball Runtime → 对话)                │
└─────────────────────┬───────────────────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────────────────┐
│                    Agent Session                             │
│  Harness: Claude Agent SDK (Claude Code)                    │
│  Model: Claude Sonnet 5 / DeepSeek V4 / Gemini...          │
└─────────────────────┬───────────────────────────────────────┘
                      │ MCP Protocol
                      ▼
┌─────────────────────────────────────────────────────────────┐
│               Buckyball Sandbox                              │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ Nix Environment                                       │   │
│  │  ├── buckyball (GitHub 克隆)                         │   │
│  │  ├── bbdev MCP Server (Python)                       │   │
│  │  │   ├── validate    - 验证 Chisel 设计              │   │
│  │  │   ├── build       - 编译 Bebop → Verilog         │   │
│  │  │   ├── simulate    - Verilator 仿真                │   │
│  │  │   └── synthesize  - 初步综合                      │   │
│  │  ├── Chisel Toolchain                                │   │
│  │  ├── Verilator                                       │   │
│  │  └── Waveform Viewer                                 │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

---

## 部署前准备

### 1. 基础设施要求

| 组件 | 最低配置 | 推荐配置 |
|------|----------|----------|
| CPU | 4 核 | 8+ 核 |
| 内存 | 8 GB | 16+ GB |
| 磁盘 | 50 GB SSD | 100+ GB NVMe |
| 网络 | 10 Mbps | 100 Mbps |

### 2. 必需服务

- [ ] mosoo 平台已部署
- [ ] Docker / Kubernetes 集群
- [ ] 外部访问 GitHub (buckyball 仓库)
- [ ] 可选: Nix Binary Cache (加速构建)

---

## 快速部署

### 方式一：Docker Compose (开发/测试)

```bash
# 进入部署目录
cd mosoo/deploy

# 启动 Buckyball Runtime
docker compose -f docker-compose.buckyball.yaml up -d

# 查看日志
docker compose -f docker-compose.buckyball.yaml logs -f
```

### 方式二：Kubernetes (生产)

```bash
# 应用 Kubernetes 配置
kubectl apply -f mosoo/deploy/kubernetes/buckyball-runtime.yaml

# 检查 Pod 状态
kubectl get pods -l app=buckyball-runtime

# 查看日志
kubectl logs -l app=buckyball-runtime -f
```

---

## 配置说明

### Runtime 配置 (`runtime-catalog.jsonc`)

```jsonc
{
  "runtimeId": "buckyball",
  "label": "Buckyball DSA",
  "transport": "claude-agent-sdk",      // 使用 Claude Code harness
  "visibility": "public",               // 对所有用户可见
  "defaultIdentity": {
    "providerId": "anthropic",          // 默认 provider
    "modelId": "claude-sonnet-5"        // 默认模型
  },
  "vendorIds": [                        // 支持的 providers
    "anthropic", "deepseek", "gemini",
    "qwen", "kimi", "zhipu", "minimax", "opencode"
  ]
}
```

### MCP Server 配置

Buckyball 使用 `sandbox-stdio` 类型的 MCP Server：

```yaml
mcpServers:
  - name: bbdev
    config:
      kind: sandbox-stdio
      command: ["nix", "develop", "-c", "python3", "bbdev/mcp/__main__.py"]
      cwd: /workspace/buckyball
      env:
        NIX_QUIET: "1"
      readinessProbe:
        type: log
        pattern: "Starting MCP server"
        timeoutSeconds: 60
```

---

## 使用流程

### 步骤 1：创建 Environment

1. 登录 mosoo Web
2. 进入 **Environments** 页面
3. 点击 **Create environment**
4. 点击 **Buckyball DSA Template** 按钮
5. 修改名称（如 `buckyball-nix`）
6. 点击 **Create**

> Template 会自动配置：
> - Nix 环境安装
> - buckyball 仓库克隆
> - Chisel 工具链
> - Verilator 仿真器

### 步骤 2：创建 Agent

1. 进入 **Agents** 页面
2. 点击 **New Agent**
3. 输入名称（如 `DSA Architect`）
4. 选择 **Buckyball DSA** runtime
5. 选择 Model（推荐 `Claude Sonnet 5`）
6. 在 **Skills** 中添加：
   - `buckyball-ball` - 创建新 Ball
   - `buckyball-verify` - 验证设计
   - `buckyball-check` - 注册检查
7. 在 **Environment** 中选择 `buckyball-nix`
8. 点击 **Create**

### 步骤 3：与 Agent 对话

进入 Agent 详情页面，选择 **Preview** 或 **Live** tab 开始对话。

**示例对话：**

```
用户: 帮我创建一个 4x4 矩阵乘法加速器，目标频率 100MHz

Agent: 我将创建一个基于 Chisel 的矩阵乘法加速器。
       开始生成代码...

       [生成中]
       - 定义数据通路
       - 实现乘加单元
       - 添加 AXI 接口
       - 编写测试用例

       设计完成，开始验证...

用户: 验证通过吗？

Agent: 验证结果：
       ✓ 综合成功 (100MHz)
       ✓ 仿真通过
       ✓ 面积: 2.3mm²
       ✓ 功耗: 150mW
```

---

## 可用命令

在对话中，Agent 可调用以下 bbdev 命令：

| 命令 | 功能 | 示例 |
|------|------|------|
| `validate` | 验证 Chisel 设计语法 | `validate(chip="toy")` |
| `build` | 编译 Bebop → Verilog | `build(chip="toy", target="synth")` |
| `simulate` | Verilator 仿真 | `simulate(binary="toy_matmul", waves=true)` |
| `check` | 检查寄存器映射 | `check(chip="toy")` |
| `debug` | 波形分析 | `debug(waveform="trace.vcd")` |
| `optimize` | PPA 优化建议 | `optimize(chip="toy", target="area")` |

---

## 运维监控

### 查看 Agent 会话

```bash
# 查看活跃会话
curl http://api-server/api/agents/{agent-id}/sessions

# 查看会话日志
curl http://api-server/api/sessions/{session-id}/logs
```

### 查看 Buckyball Sandbox 状态

```bash
# Docker
docker exec buckyball-runtime nix develop -c sbt show

# Kubernetes
kubectl exec -it buckyball-pod -- nix develop -c sbt show
```

### 常见问题排查

| 问题 | 原因 | 解决方案 |
|------|------|----------|
| MCP 连接超时 | Nix 构建未完成 | 增加 `timeoutSeconds` 或预构建 |
| 编译失败 | Chisel 语法错误 | 查看 sandbox 日志 |
| 仿真挂起 | 死锁或无限循环 | 使用 `timeout` 参数 |
| 产物未上传 | R2/S3 配置错误 | 检查 `BBDEV_ARTIFACT_BUCKET` |

---

## 下一步

- [查看技术实现文档](./IMPLEMENTATION_STATUS.md)
- [查看 API 参考](./buckyball-agent-runtime.md)
- [配置 CI/CD 集成](./buckyball-agent-runtime-impl.md)

---

*最后更新: 2026-08-03*
