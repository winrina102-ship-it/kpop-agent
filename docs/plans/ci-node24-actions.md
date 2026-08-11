# Plan: GitHub Actions Node 24 升级

1. 用契约测试锁定 Node 24 和 Action major versions，并记录 Red。
2. 升级 `.github/workflows/quality.yml`，保持质量命令与检查名称不变。
3. 运行契约测试和完整 `quality:pre-push`。
4. 提交、推送并创建草稿 PR，验证远端不再报告 Node 20 弃用警告。
