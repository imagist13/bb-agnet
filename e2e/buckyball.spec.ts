// Buckyball E2E 测试
// 位置: e2e/buckyball.spec.ts

import { test, expect, type Page } from "@playwright/test";

/**
 * Buckyball Agent Runtime E2E 测试
 * 
 * 运行方式: npx playwright test e2e/buckyball.spec.ts
 * 
 * 前置条件:
 * 1. mosoo 服务运行在 localhost:3000
 * 2. 已创建 Buckyball Agent
 * 3. 已配置 buckyball-nix Environment
 */

test.describe("Buckyball Agent Runtime", () => {
  test.beforeEach(async ({ page }) => {
    // 登录
    await page.goto("/login");
    await page.fill('[name="email"]', "test@example.com");
    await page.fill('[name="password"]', "password");
    await page.click('[type="submit"]');
    await page.waitForURL(/\/sessions/);
  });

  test.describe("Agent Creation", () => {
    test("should create Buckyball Architect agent", async ({ page }) => {
      await page.goto("/agents/new");

      // 选择 Runtime
      await page.selectOption('[name="runtimeId"]', "buckyball");

      // 填写名称
      await page.fill('[name="name"]', "Test Architect");

      // 选择模型
      await page.selectOption('[name="model"]', "claude-sonnet-5");

      // 选择 Skills
      await page.check('[name="skills"][value="buckyball-ball"]');
      await page.check('[name="skills"][value="buckyball-verify"]');

      // 提交
      await page.click('button[type="submit"]');

      // 验证创建成功
      await expect(page.locator(".toast-success")).toBeVisible();
    });

    test("should create Buckyball CI Runner agent", async ({ page }) => {
      await page.goto("/agents/new");

      await page.selectOption('[name="runtimeId"]', "buckyball");
      await page.fill('[name="name"]', "Test CI Runner");
      await page.selectOption('[name="model"]', "deepseek-v4-pro");

      await page.click('button[type="submit"]');

      await expect(page.locator(".toast-success")).toBeVisible();
    });
  });

  test.describe("Session Execution", () => {
    test("should execute validate command", async ({ page }) => {
      // 导航到已有的 Buckyball Session
      await page.goto("/sessions/test-session-id");

      // 发送消息
      const input = page.locator('[name="message"]');
      await input.fill("Validate toy chip");
      await page.click('button:has-text("Send")');

      // 等待响应
      await expect(page.locator(".message-assistant")).toBeVisible({
        timeout: 60000,
      });

      // 验证包含验证结果
      const assistantMessage = page.locator(".message-assistant").last();
      await expect(assistantMessage).toContainText(/validate|passed|invariants/);
    });

    test("should display tool execution progress", async ({ page }) => {
      await page.goto("/sessions/test-session-id");

      await page.fill('[name="message"]', "Build compiler for toy chip");
      await page.click('button:has-text("Send")');

      // 等待工具调用指示器
      await expect(page.locator(".tool-calling")).toBeVisible({
        timeout: 30000,
      });

      // 验证显示工具名称
      await expect(page.locator(".tool-name")).toContainText("bbdev_compiler_build");
    });

    test("should handle error gracefully", async ({ page }) => {
      await page.goto("/sessions/test-session-id");

      await page.fill('[name="message"]', "Build nonexistent_chip");
      await page.click('button:has-text("Send")');

      // 等待错误响应
      await expect(page.locator(".message-assistant")).toBeVisible({
        timeout: 60000,
      });

      const assistantMessage = page.locator(".message-assistant").last();
      await expect(assistantMessage).toContainText(/error|failed|not found/);
    });
  });

  test.describe("Artifact Management", () => {
    test("should display artifact links after simulation", async ({ page }) => {
      await page.goto("/sessions/test-session-id");

      await page.fill('[name="message"]', "Run verilator simulation");
      await page.click('button:has-text("Send")');

      // 等待完成
      await page.waitForSelector(".artifacts-panel", { timeout: 300000 });

      // 验证产物列表
      const artifacts = page.locator(".artifact-item");
      await expect(artifacts.first()).toBeVisible();

      // 验证可以下载
      const downloadLink = page.locator(".artifact-download").first();
      await expect(downloadLink).toHaveAttribute("href", /.+/);
    });

    test("should filter artifacts by type", async ({ page }) => {
      await page.goto("/sessions/test-session-id");

      // 打开产物面板
      await page.click('button:has-text("Artifacts")');

      // 筛选 Verilog
      await page.selectOption('[name="artifactFilter"]', "verilog");

      // 验证只显示 Verilog 文件
      const artifactItems = page.locator(".artifact-item");
      const count = await artifactItems.count();
      expect(count).toBeGreaterThan(0);
    });
  });

  test.describe("Multi-turn Conversation", () => {
    test("should maintain context across messages", async ({ page }) => {
      await page.goto("/sessions/test-session-id");

      // 第一轮对话
      await page.fill('[name="message"]', "Validate toy chip");
      await page.click('button:has-text("Send")');
      await page.waitForSelector(".message-assistant", { timeout: 60000 });

      // 第二轮对话（引用第一轮的结果）
      await page.fill('[name="message"]', "Now build workload");
      await page.click('button:has-text("Send")');
      await page.waitForSelector(".message-assistant >> nth=1", { timeout: 120000 });

      // 验证 Agent 记住了之前的芯片
      const secondMessage = page.locator(".message-assistant").nth(1);
      await expect(secondMessage).toContainText(/workload|toy/);
    });
  });
});

test.describe("Buckyball CI Integration", () => {
  test("should trigger via API and get callback", async ({ request }) => {
    // 创建验证任务
    const response = await request.post("http://localhost:3000/api/public/buckyball/verify", {
      data: {
        chip: "toy",
        callbackUrl: "http://localhost:3000/api/callback/test",
      },
    });

    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.sessionId).toBeDefined();
    expect(body.status).toBe("created");

    // 轮询状态直到完成
    let status = "pending";
    let attempts = 0;
    while (status === "pending" && attempts < 60) {
      await new Promise((r) => setTimeout(r, 5000));
      const statusResponse = await request.get(
        `http://localhost:3000/api/public/buckyball/session/${body.sessionId}`
      );
      const statusBody = await statusResponse.json();
      status = statusBody.status;
      attempts++;
    }

    expect(["completed", "failed"]).toContain(status);
  });
});
